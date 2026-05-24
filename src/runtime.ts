// ============================================================
// RUNTIME — The delivery loop (v2 — four delivery modes)
// ============================================================
//
// Data arrives at a node. Grammar processes it. Deliver result.
// Repeat. Four delivery modes built in:
//
//   sequential  — one target at a time (default)
//   parallel    — all targets simultaneously
//   suspended   — pause, wait for external signal or timeout
//   collected   — buffer signals, merge when count reached
//
// The engine does NOT know what "fan", "gate", or "join" ARE.
// It knows HOW to deliver in these modes. Language modules
// USE these modes by setting deliveryMode in their ProcessResult.

import type { EngineNode, RuntimeEvent, RuntimeEventListener, LoggedEvent } from './types.js';
import type { NodeSystem } from './node.js';
import type { EdgeSystem } from './edge.js';
import type { GraphEngine } from './engine.js';

const MAX_EVENT_LOG = 500;

// ── Suspension registry ─────────────────────────────────────

interface Suspension {
  node: EngineNode;
  timer?: ReturnType<typeof setTimeout>;
  targets: { edgeId: string; payload: any }[];
  originalPayload?: any;
}

// ── Collector registry ──────────────────────────────────────

interface Collector {
  expected: number;
  collected: { edgeId: string; payload: any }[];
}

// ── Runtime ─────────────────────────────────────────────────

export class Runtime {
  private nodeSystem: NodeSystem;
  private edgeSystem: EdgeSystem;
  private engine: GraphEngine;
  private listeners: RuntimeEventListener[] = [];
  private eventLog: LoggedEvent[] = [];
  private bootTime: number;

  // Delivery mode registries
  private suspensions = new Map<string, Suspension>();
  private collectors = new Map<string, Collector>();

  // Track active processing depth for running flag
  private activeCount = 0;

  constructor(
    nodeSystem: NodeSystem,
    edgeSystem: EdgeSystem,
    engine: GraphEngine
  ) {
    this.nodeSystem = nodeSystem;
    this.edgeSystem = edgeSystem;
    this.engine = engine;
    this.bootTime = Date.now();
  }

  /** Get all recorded events since boot (or last clear) */
  getEventLog(): LoggedEvent[] {
    return [...this.eventLog];
  }

  /** Clear the event log */
  clearEventLog(): void {
    this.eventLog = [];
  }

  /** Check if the runtime is currently processing */
  isRunning(): boolean {
    return this.activeCount > 0;
  }

  // ── Injection ─────────────────────────────────────────────

  /** Inject data at a node. Starts the delivery loop. */
  async inject(nodeId: string, payload: any): Promise<void> {
    const node = this.nodeSystem.read(nodeId);
    if (!node) {
      this.emit({ type: 'node-error', nodeId, error: `Node not found: ${nodeId}` });
      return;
    }

    if (!this.engine.isGrammarActive()) {
      this.emit({ type: 'node-error', nodeId, error: 'No grammar registered' });
      return;
    }

    await this.processNode(node, payload);
  }

  /**
   * Resume a suspended gate by injecting data into it.
   * Returns true if the gate was found and resumed, false otherwise.
   *
   * Options:
   *   condition — only fire edges whose properties.on match this value
   *   mergeOriginal — merge resume payload with original pre-suspension payload
   */
  async resume(gateId: string, payload: any, options?: { condition?: string; mergeOriginal?: boolean }): Promise<boolean> {
    const suspension = this.suspensions.get(gateId);
    if (!suspension) return false;

    if (suspension.timer) {
      clearTimeout(suspension.timer);
    }

    this.suspensions.delete(gateId);

    // Optionally merge resume payload with original pre-suspension payload
    const effectivePayload = options?.mergeOriginal !== false && suspension.originalPayload
      ? { ...suspension.originalPayload, ...payload }
      : payload;

    this.emit({
      type: 'node-processed',
      nodeId: gateId,
      payload: effectivePayload,
    });

    // Filter targets by condition if specified
    const targets = options?.condition
      ? suspension.targets.filter(t => {
          const edge = this.edgeSystem.read(t.edgeId);
          if (!edge) return false;
          const on = edge.properties?.on;
          if (on === undefined || on === null) {
            // Default branch — fires when no specific condition matches
            const hasMatchingEdge = suspension.targets.some(other => {
              const otherEdge = this.edgeSystem.read(other.edgeId);
              return otherEdge?.properties?.on === options.condition;
            });
            return !hasMatchingEdge;
          }
          return on === options.condition;
        })
      : suspension.targets;

    // Wrap delivery in try/catch — errors in downstream processing
    // should not crash the server or propagate as unhandled rejections.
    // The resume itself succeeded; downstream errors are emitted as node-error events.
    try {
      await this.deliverTargets(targets.map(t => ({ ...t, payload: effectivePayload })));
    } catch (err) {
      this.emit({
        type: 'node-error',
        nodeId: gateId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return true;
  }

  /**
   * Get the list of currently suspended gate IDs.
   */
  getSuspendedGates(): string[] {
    return [...this.suspensions.keys()];
  }

  /**
   * Deliver to a collector. Buffers the signal and fires
   * when expectCount is reached.
   */
  async collect(nodeId: string, payload: any, edgeId: string, expectCount: number): Promise<void> {
    let collector = this.collectors.get(nodeId);
    if (!collector) {
      collector = { expected: expectCount, collected: [] };
      this.collectors.set(nodeId, collector);
    }

    collector.collected.push({ edgeId, payload });

    if (collector.collected.length >= collector.expected) {
      const results: any[] = [];
      const errors: any[] = [];

      for (const item of collector.collected) {
        if (item.payload?.__errorSignal) {
          errors.push(item.payload);
        } else {
          results.push(item.payload);
        }
      }

      const merged = {
        results,
        errors,
        count: collector.collected.length,
        successCount: results.length,
        errorCount: errors.length,
      };

      this.collectors.delete(nodeId);

      const node = this.nodeSystem.read(nodeId);
      if (!node) return;

      await this.processNode(node, merged);
    }
  }

  // ── Event listeners ───────────────────────────────────────

  /** Listen to runtime events */
  onEvent(listener: RuntimeEventListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  // ── Internal: Node Processing ─────────────────────────────

  private async processNode(node: EngineNode, payload: any): Promise<void> {
    this.activeCount++;

    try {
      const result = await this.engine.processNode(node, payload);

      this.emit({
        type: 'node-processed',
        nodeId: node.id,
        payload: result.result,
      });

      const mode = result.deliveryMode ?? 'sequential';

      switch (mode) {
        case 'sequential':
          await this.deliverSequential(result.targets);
          break;

        case 'parallel':
          await this.deliverParallel(result.targets);
          break;

        case 'suspended':
          this.deliverSuspended(node, result);
          break;

        case 'collected':
          await this.collect(node.id, result.result, result.targets[0]?.edgeId ?? '', result.expectCount ?? 2);
          break;
      }

      if (result.targets.length === 0 && mode !== 'collected') {
        this.emit({ type: 'flow-done', nodeId: node.id, payload: result.result });
      }

    } catch (error) {
      await this.handleError(node, payload, error);
    } finally {
      this.activeCount--;
    }
  }

  // ── Delivery Modes ────────────────────────────────────────

  private async deliverSequential(targets: { edgeId: string; payload: any }[]): Promise<void> {
    for (const target of targets) {
      const edge = this.edgeSystem.read(target.edgeId);
      if (!edge) continue;

      const destNode = this.nodeSystem.read(edge.to);
      if (!destNode) continue;

      await this.processNode(destNode, target.payload);
    }
  }

  private async deliverParallel(targets: { edgeId: string; payload: any }[]): Promise<void> {
    const promises = targets.map(async (target) => {
      const edge = this.edgeSystem.read(target.edgeId);
      if (!edge) return;

      const destNode = this.nodeSystem.read(edge.to);
      if (!destNode) return;

      try {
        await this.processNode(destNode, target.payload);
      } catch (error) {
        // In parallel mode, one failure doesn't stop others
      }
    });

    await Promise.allSettled(promises);
  }

  private deliverSuspended(
    node: EngineNode,
    result: { result: any; targets: { edgeId: string; payload: any }[]; gateId?: string; timeout?: number }
  ): void {
    const gateId = result.gateId ?? node.id;
    const timeout = result.timeout;

    const existing = this.suspensions.get(gateId);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }

    const suspension: Suspension = {
      node,
      targets: result.targets,
      originalPayload: result.result,
    };

    if (timeout && timeout > 0) {
      suspension.timer = setTimeout(() => {
        if (!this.suspensions.has(gateId)) return;
        this.suspensions.delete(gateId);

        const timeoutPayload = { ...result.result, __timedOut: true };

        this.emit({
          type: 'node-processed',
          nodeId: node.id,
          payload: timeoutPayload,
        });

        this.deliverTargets(result.targets.map(t => ({
          ...t,
          payload: timeoutPayload,
        })));
      }, timeout * 1000);
    }

    this.suspensions.set(gateId, suspension);

    this.emit({ type: 'gate-suspended', nodeId: node.id, payload: { gateId } });
    this.emit({ type: 'flow-done', nodeId: node.id, payload: result.result });
  }

  private async deliverTargets(targets: { edgeId: string; payload: any }[]): Promise<void> {
    for (const target of targets) {
      const edge = this.edgeSystem.read(target.edgeId);
      if (!edge) continue;

      const destNode = this.nodeSystem.read(edge.to);
      if (!destNode) continue;

      await this.processNode(destNode, target.payload);
    }
  }

  // ── Error Handling ────────────────────────────────────────

  private async handleError(node: EngineNode, payload: any, error: unknown): Promise<void> {
    try {
      await this.handleErrorInner(node, payload, error);
    } catch (secondaryError) {
      // Error during error handling — emit but don't throw.
      // Prevents unhandled rejections from crashing the server.
      this.emit({
        type: 'node-error',
        nodeId: node.id,
        error: `Error handler failed: ${secondaryError instanceof Error ? secondaryError.message : String(secondaryError)}`,
      });
    }
  }

  private async handleErrorInner(node: EngineNode, payload: any, error: unknown): Promise<void> {
    const errorResult = await this.engine.processError(node, error);

    const errorMessage = error instanceof Error ? error.message : String(error);

    const errorSignal = {
      pieceId: node.id,
      error: errorMessage,
      payload: payload,
      timestamp: new Date().toISOString(),
    };

    const outgoing = this.edgeSystem.getOutgoing(node.id);
    const errorWires = outgoing.filter(
      (edge) => edge.properties?.error === true || edge.properties?.error === 'true'
    );

    if (errorWires.length > 0) {
      this.emit({
        type: 'node-error',
        nodeId: node.id,
        error: errorMessage,
      });

      for (const wire of errorWires) {
        const destNode = this.nodeSystem.read(wire.to);
        if (destNode) {
          await this.processNode(destNode, errorSignal);
        }
      }
      return;
    }

    this.emit({
      type: 'node-error',
      nodeId: node.id,
      error: errorMessage,
    });

    if (errorResult.action === 'retry') {
      try {
        const result = await this.engine.processNode(node, payload);
        this.emit({ type: 'node-processed', nodeId: node.id, payload: result.result });

        await this.deliverSequential(result.targets);
      } catch {
        // Retry failed too — stop
      }
    }

    if (errorResult.targets) {
      for (const target of errorResult.targets) {
        const edge = this.edgeSystem.read(target.edgeId);
        if (!edge) continue;
        const destNode = this.nodeSystem.read(edge.to);
        if (!destNode) continue;
        await this.processNode(destNode, target.payload);
      }
    }
  }

  // ── Event Emission ────────────────────────────────────────

  private emit(event: RuntimeEvent): void {
    if (this.eventLog.length >= MAX_EVENT_LOG) {
      this.eventLog.shift();
    }
    this.eventLog.push({ t: Date.now() - this.bootTime, event });

    for (const listener of this.listeners) {
      listener(event);
    }
  }
}