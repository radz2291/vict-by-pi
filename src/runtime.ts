// ============================================================
// RUNTIME — The delivery loop
// ============================================================
//
// Data arrives at a node. Grammar processes it. Deliver result.
// Repeat. That's all this does. No thinking. No opinions.
// The grammar decides everything. The runtime just delivers.

import type { EngineNode, RuntimeEvent, RuntimeEventListener, LoggedEvent } from './types.js';
import type { NodeSystem } from './node.js';
import type { EdgeSystem } from './edge.js';
import type { GrammarSlot } from './grammar-slot.js';

const MAX_EVENT_LOG = 500;

export class Runtime {
  private nodeSystem: NodeSystem;
  private edgeSystem: EdgeSystem;
  private grammarSlot: GrammarSlot;
  private listeners: RuntimeEventListener[] = [];
  private running = false;
  private eventLog: LoggedEvent[] = [];
  private bootTime: number;

  constructor(
    nodeSystem: NodeSystem,
    edgeSystem: EdgeSystem,
    grammarSlot: GrammarSlot
  ) {
    this.nodeSystem = nodeSystem;
    this.edgeSystem = edgeSystem;
    this.grammarSlot = grammarSlot;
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

  /** Inject data at a node. Starts the delivery loop. */
  async inject(nodeId: string, payload: any): Promise<void> {
    const node = this.nodeSystem.read(nodeId);
    if (!node) {
      this.emit({ type: 'node-error', nodeId, error: `Node not found: ${nodeId}` });
      return;
    }

    if (!this.grammarSlot.isActive()) {
      this.emit({ type: 'node-error', nodeId, error: 'No grammar registered' });
      return;
    }

    await this.processNode(node, payload);
  }

  /** Listen to runtime events */
  onEvent(listener: RuntimeEventListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  /** Check if the runtime is currently processing */
  isRunning(): boolean {
    return this.running;
  }

  // ── Internal ──

  private async processNode(node: EngineNode, payload: any): Promise<void> {
    this.running = true;

    try {
      // Let the grammar process this node
      const result = await this.grammarSlot.processNode(node, payload);

      // Emit processed event
      this.emit({
        type: 'node-processed',
        nodeId: node.id,
        payload: result.result,
      });

      // Deliver to each target
      for (const target of result.targets) {
        // Find the edge
        const edge = this.edgeSystem.read(target.edgeId);
        if (!edge) continue;

        // Find the destination node
        const destNode = this.nodeSystem.read(edge.to);
        if (!destNode) continue;

        // If the destination is a composed node, check if it has children
        // If it does, the grammar handles entering the sub-graph
        // The runtime just delivers — same loop regardless

        await this.processNode(destNode, target.payload);
      }

      // If this was a leaf node with no targets flowing out, signal done
      if (result.targets.length === 0) {
        this.emit({ type: 'flow-done', nodeId: node.id, payload: result.result });
      }

    } catch (error) {
      // Grammar processing failed — let grammar decide what to do
      const errorResult = await this.grammarSlot.processError(node, error);

      this.emit({
        type: 'node-error',
        nodeId: node.id,
        error: error instanceof Error ? error.message : String(error),
      });

      // If grammar says retry, try once more
      if (errorResult.action === 'retry') {
        try {
          const result = await this.grammarSlot.processNode(node, payload);
          this.emit({ type: 'node-processed', nodeId: node.id, payload: result.result });

          for (const target of result.targets) {
            const edge = this.edgeSystem.read(target.edgeId);
            if (!edge) continue;
            const destNode = this.nodeSystem.read(edge.to);
            if (!destNode) continue;
            await this.processNode(destNode, target.payload);
          }
        } catch {
          // Retry failed too — stop
        }
      }

      // If grammar provides error targets, deliver to them
      if (errorResult.targets) {
        for (const target of errorResult.targets) {
          const edge = this.edgeSystem.read(target.edgeId);
          if (!edge) continue;
          const destNode = this.nodeSystem.read(edge.to);
          if (!destNode) continue;
          await this.processNode(destNode, target.payload);
        }
      }

    } finally {
      this.running = false;
    }
  }

  private emit(event: RuntimeEvent): void {
    // Record before broadcast
    if (this.eventLog.length >= MAX_EVENT_LOG) {
      this.eventLog.shift();
    }
    this.eventLog.push({ t: Date.now() - this.bootTime, event });

    // Broadcast
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
