// ============================================================
// APP INSTANCE — Factory for creating configured AppInstance
// ============================================================
//
// Builds a full v4-B AppInstance from an engine + grammar.
// Used by boot.ts and multi-boot.ts to avoid duplicating the
// AppInstance assembly logic.

import type { GraphEngine, RuntimeEvent, LoggedEvent, BootableGrammar, EditBatch, EditBatchResult, TestResult, GrammarDefinition, ParsedBlueprintData } from '@vict/engine';
import type { AppInstance, ExecutionResult, InspectionResult, Servable } from './types.js';

export interface AppInstanceConfig {
  engine: GraphEngine;
  grammar: GrammarDefinition;
  parsedBlueprint?: ParsedBlueprintData;
  checkParser?: (yaml: string) => ParsedBlueprintData;
  grammarEvents?: any[];
  // For multi-grammar: data layer keyed by grammar ID
  stateManagerMap?: Map<string, any>;
  // For multi-grammar: all sub-grammars
  grammarDefs?: Map<string, GrammarDefinition>;
}

export function createAppInstance(config: AppInstanceConfig): AppInstance {
  const { engine, grammar, checkParser, stateManagerMap } = config;
  const grammarEvents = config.grammarEvents ?? [];

  return {
    engine,
    grammar,

    async inject(nodeId: string, payload: any): Promise<void> {
      await engine.inject(nodeId, payload);
    },

    read(storeId: string): any[] {
      if ('stateManager' in grammar && (grammar as any).stateManager) {
        return (grammar as any).stateManager.read(storeId);
      }
      return [];
    },

    onEvent(listener: (event: RuntimeEvent) => void): () => void {
      return engine.onEvent(listener);
    },

    onGrammarEvent(listener: (event: any) => void): () => void {
      if ('onEvent' in grammar && typeof grammar.onEvent === 'function') {
        // @ts-ignore
        return grammar.onEvent(listener);
      }
      return () => {};
    },

    setFlow(flowName: string): void {
      if ('setExecutionFlow' in grammar) {
        (grammar as any).setExecutionFlow(flowName);
      }
    },

    describe() {
      return engine.describe();
    },

    getEngineLog() {
      return engine.getEventLog();
    },

    getGrammarLog() {
      return [...grammarEvents];
    },

    clearLogs() {
      engine.clearEventLog();
      grammarEvents.length = 0;
    },

    check(blueprintYaml: string) {
      if (!checkParser) {
        throw new Error('check(yaml) not available — provide checkParser in BootConfig');
      }
      const parsed = checkParser(blueprintYaml);
      return engine.check(parsed.engine);
    },

    async execute(nodeId: string, payload: any): Promise<ExecutionResult> {
      const engineEvents: LoggedEvent[] = [];
      const capturedGrammarEvents: any[] = [];
      const start = Date.now();

      const unsubEngine = engine.onEvent(e => engineEvents.push(
        { t: Date.now() - start, event: e }
      ));

      let unsubGrammar: () => void = () => {};
      if ('onEvent' in grammar && typeof grammar.onEvent === 'function') {
        // @ts-ignore
        unsubGrammar = grammar.onEvent((e: any) => capturedGrammarEvents.push(e));
      }

      try {
        await engine.inject(nodeId, payload);
      } catch {
        // inject may throw
      }

      unsubEngine();
      unsubGrammar();

      const errors = engineEvents
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      // Detect suspension: check if any gate is now suspended
      const suspendedGates = engine.getSuspendedGates();
      const suspended = suspendedGates.length > 0;
      const suspendedAt = suspended ? suspendedGates[suspendedGates.length - 1] : undefined;

      return {
        success: errors.length === 0,
        suspended,
        suspendedAt,
        events: engineEvents,
        grammarEvents: capturedGrammarEvents,
        errors,
        duration: Date.now() - start,
      };
    },

    inspect(): InspectionResult {
      const grammarSchema = engine.describe();

      // Merge pieces from grammar (populated at boot) AND engine (added via edits)
      const grammarPieces = ('pieces' in grammar) ?
        [...(grammar as any).pieces.values()].map((p: any) => ({
          id: p.id, type: p.type, does: p.does, ...p.properties,
        })) : [];
      const engineNodes = engine.getAllNodes();
      const grammarPieceIds = new Set(grammarPieces.map((p: any) => p.id));
      const editPieces = engineNodes
        .filter(n => !grammarPieceIds.has(n.id))
        .map(n => ({ id: n.id, type: n.type, ...n.properties }));
      const pieces = [...grammarPieces, ...editPieces];

      const flows = ('flows' in grammar) ?
        [...(grammar as any).flows.values()].map((f: any) => ({
          name: f.name, does: f.does, connectionCount: f.connections.length,
        })) : [];

      const dataStores = ('stateManager' in grammar) ?
        (grammar as any).stateManager.snapshot() : {};

      const eventLog = engine.getEventLog();
      const errors = eventLog
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      return {
        grammar: grammarSchema,
        pieces,
        flows,
        dataStores,
        eventLog,
        errors,
      };
    },

    edit(batch: EditBatch): EditBatchResult {
      const result = engine.edit(batch);

      // Sync grammar pieces with engine nodes after successful edits
      if (result.applied && 'syncPieces' in grammar && typeof (grammar as any).syncPieces === 'function') {
        (grammar as any).syncPieces(engine.getAllNodes(), result.changes.added, result.changes.removed);
      }

      return result;
    },

    async test(pieceId: string, payload: any): Promise<TestResult> {
      return engine.test(pieceId, payload);
    },

    getGraph(): string {
      return buildGraphYaml(engine);
    },

    async resumeGate(gateId: string, payload: any, condition?: string): Promise<import('@vict/engine').ResumeResult> {
      const start = Date.now();
      const events: LoggedEvent[] = [];

      const unsub = engine.onEvent(e => events.push({
        t: Date.now() - start,
        event: e,
      }));

      try {
        const resumed = await engine.resume(gateId, payload, {
          condition,
          mergeOriginal: true,
        });

        if (!resumed) {
          return {
            resumed: false,
            gateId,
            events: [],
            error: `Gate '${gateId}' is not suspended`,
          };
        }
      } catch (err) {
        return {
          resumed: false,
          gateId,
          events: [],
          error: err instanceof Error ? err.message : String(err),
        };
      } finally {
        unsub();
      }

      const processedEvents = events.filter(e => e.event.type === 'node-processed');
      let branch: string | undefined;
      if (processedEvents.length > 0) {
        const lastGateEvent = processedEvents.find(e => e.event.nodeId === gateId);
        const p = lastGateEvent?.event.payload;
        if (p?.__timedOut) {
          branch = 'timeout';
        } else {
          branch = condition ?? 'responded';
        }
      }

      return {
        resumed: true,
        gateId,
        branch,
        events,
      };
    },
  };
}

// ── Servable adapter ────────────────────────────────────────
// Wraps an AppInstance as a Servable for HTTP serving

export function toServable(app: AppInstance): Servable {
  return {
    engine: app.engine,
    execute: (nodeId, payload) => app.execute(nodeId, payload),
    inspect: () => app.inspect(),
    check: app.check ? (yaml: string) => app.check(yaml) : undefined,
    edit: (batch) => app.edit(batch),
    test: (pieceId, payload) => app.test(pieceId, payload),
    getGraph: () => app.getGraph(),
    trace: (pieceId) => buildTrace(app, pieceId),
    resumeGate: (gateId, payload, condition?) => app.resumeGate(gateId, payload, condition),
  };
}

// ── Helpers ─────────────────────────────────────────────────

function buildGraphYaml(engine: GraphEngine): string {
  const nodes = engine.getAllNodes();
  const edges = engine.getAllEdges();

  const pieces = nodes.map(n =>
    `  - id: ${n.id}\n    type: ${n.type}\n    properties: ${JSON.stringify(n.properties)}`
  ).join('\n');

  const wires = edges.map(e => {
    const parts: string[] = [`from: ${e.from}`, `to: ${e.to}`];
    const carries = e.properties?.carries ?? e.properties?.on;
    if (carries) parts.push(`carries: ${carries}`);
    const isError = e.properties?.error === true || e.properties?.error === 'true' || e.properties?.error === true;
    if (isError) parts.push('error: true');
    return `  - { ${parts.join(', ')} }`;
  }).join('\n');

  return `pieces:\n${pieces}\n\nwires:\n${wires}`;
}

function buildTrace(app: AppInstance, pieceId: string) {
  const nodes: any[] = [];
  const edges: any[] = [];
  const visited = new Set<string>();

  function walk(id: string) {
    if (visited.has(id)) return;
    visited.add(id);

    const node = app.engine.getNode(id);
    if (!node) return;

    nodes.push({
      id: node.id,
      type: node.type,
      properties: node.properties,
      contracts: {
        input: node.properties?.input,
        output: node.properties?.output,
      },
    });

    const outgoing = app.engine.getOutgoing(id);
    for (const edge of outgoing) {
      edges.push({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        carries: edge.properties?.carries,
        error: edge.properties?.error ?? false,
      });
      walk(edge.to);
    }
  }

  walk(pieceId);

  return { pieceId, nodes, edges };
}
