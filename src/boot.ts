// ============================================================
// BOOT — Boots any grammar from pre-built instances
// ============================================================
//
// One function: boot(config) → AppInstance
// Accepts a pre-built GrammarDefinition + pre-parsed blueprint.
// No grammar-specific imports. Fully agnostic.

import { GraphEngine } from '@vict/engine';
import { writeFileSync } from 'node:fs';
import type { RuntimeEvent, LoggedEvent, BootableGrammar, EditBatch, EditBatchResult, TestResult, EngineEdge } from '@vict/engine';
import type { BootConfig, AppInstance, ExecutionResult, InspectionResult, TraceResult } from './types.js';

// ── boot() ──────────────────────────────────────────────────

export async function boot(config: BootConfig): Promise<AppInstance> {
  const { grammar, parsedBlueprint, blueprintPath } = config;

  // 1. Pre-load pieces/flows into grammar (for validation during engine.load())
  if ('preBoot' in grammar && typeof (grammar as BootableGrammar).preBoot === 'function') {
    (grammar as BootableGrammar).preBoot!({
      pieces: parsedBlueprint.pieces,
      flows: parsedBlueprint.flows,
      effects: parsedBlueprint.effects,
    });
  }

  // 2. Create engine + register grammar
  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  // 3. Load blueprint into engine
  const loadResult = engine.load(parsedBlueprint.engine);
  if (!loadResult.success) {
    throw new Error(`Blueprint load failed:\n${loadResult.errors.map(e => `  - ${e.message}`).join('\n')}`);
  }

  // 4. Post-load initialization via BootableGrammar lifecycle
  if ('boot' in grammar && typeof (grammar as BootableGrammar).boot === 'function') {
    await (grammar as BootableGrammar).boot!(
      {
        pieces: parsedBlueprint.pieces,
        flows: parsedBlueprint.flows,
        effects: parsedBlueprint.effects,
      },
      (nodeId) => engine.getOutgoing(nodeId)
    );

    if ('setIncomingLookup' in grammar && typeof (grammar as any).setIncomingLookup === 'function') {
      (grammar as any).setIncomingLookup((nodeId: string) => engine.getIncoming(nodeId));
    }
  }

  // 5. Return AppInstance
  const grammarEvents: any[] = [];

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
        // @ts-ignore — grammar may not have onEvent
        return grammar.onEvent(listener);
      }
      return () => {};
    },

    setFlow(flowName: string): void {
      if ('setExecutionFlow' in grammar) {
        (grammar as any).setExecutionFlow(flowName);
      }
    },

    // ── Agent Queryability ──────────────────────────────────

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
      if (!config.checkParser) {
        throw new Error('check(yaml) not available — provide checkParser in BootConfig');
      }
      const parsed = config.checkParser(blueprintYaml);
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

      // Snapshot gates before execution so we can detect NEW suspensions
      const gatesBefore = new Set(engine.getSuspendedGates());

      try {
        await engine.inject(nodeId, payload);
      } catch {
        // inject may throw — capture in result
      }

      unsubEngine();
      unsubGrammar();

      const errors = engineEvents
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      // Detect suspension: only report if THIS execution caused a new suspension
      const gatesAfter = engine.getSuspendedGates();
      const newSuspended = gatesAfter.filter(g => !gatesBefore.has(g));
      const suspended = newSuspended.length > 0;
      const suspendedAt = suspended ? newSuspended[newSuspended.length - 1] : undefined;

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
      const grammarId = grammar.id;

      // Merge pieces from grammar (populated at boot) AND engine (added via edits)
      const grammarPieces = ('pieces' in grammar) ?
        [...(grammar as any).pieces.values()].map((p: any) => ({
          id: p.id, type: p.type, does: p.does, language: grammarId, ...p.properties,
        })) : [];
      // Engine nodes that aren't already in grammar pieces
      const engineNodes = engine.getAllNodes();
      const grammarPieceIds = new Set(grammarPieces.map((p: any) => p.id));
      const editPieces = engineNodes
        .filter(n => !grammarPieceIds.has(n.id))
        .map(n => ({ id: n.id, type: n.type, language: grammarId, ...n.properties }));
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

    // ── Live Editing (v4-B) ──────────────────────────────────

    edit(batch: EditBatch): EditBatchResult {
      const result = engine.edit(batch);

      // Sync grammar pieces with engine nodes after successful edits
      if (result.applied && 'syncPieces' in grammar && typeof (grammar as any).syncPieces === 'function') {
        (grammar as any).syncPieces(engine.getAllNodes(), result.changes.added, result.changes.removed);
      }

      // Persist successful edits to blueprint file
      if (result.applied && blueprintPath) {
        try {
          const yaml = buildGraphYaml(
            engine,
            'pieces' in grammar ? (grammar as any).pieces as Map<string, any> : undefined,
            'flows' in grammar ? (grammar as any).flows as Map<string, any> : undefined,
          );
          writeFileSync(blueprintPath, yaml, 'utf-8');
        } catch {
          // Persistence failure shouldn't fail the edit
        }
      }

      return result;
    },

    async test(pieceId: string, payload: any): Promise<TestResult> {
      return engine.test(pieceId, payload);
    },

    getGraph(): string {
      return buildGraphYaml(
        engine,
        'pieces' in grammar ? (grammar as any).pieces as Map<string, any> : undefined,
        'flows' in grammar ? (grammar as any).flows as Map<string, any> : undefined,
      );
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

      // Determine which branch was taken by finding the last processed event for the gate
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

    resetGraph(): { removedNodes: number; removedEdges: number } {
      const nodeCount = engine.getAllNodes().length;
      const edgeCount = engine.getAllEdges().length;

      // Build a batch to remove everything
      const batch: EditBatch = {
        add: [],
        remove: [
          ...engine.getAllEdges().map(e => ({ type: 'edge' as const, id: e.id })),
          ...engine.getAllNodes().map(n => ({ type: 'node' as const, id: n.id })),
        ],
      };

      engine.edit(batch);

      // Clear grammar piece/flow maps
      if ('pieces' in grammar && (grammar as any).pieces instanceof Map) {
        (grammar as any).pieces.clear();
      }
      if ('flows' in grammar && (grammar as any).flows instanceof Map) {
        (grammar as any).flows.clear();
      }

      return { removedNodes: nodeCount, removedEdges: edgeCount };
    },
  };
}

// ── Helpers ─────────────────────────────────────────────────

// ── YAML String Quoting ────────────────────────────────────
// Quotes strings that contain YAML-special characters (colons,
// hashes, etc.) to prevent parse errors on restart.

function yamlQuote(str: string): string {
  if (
    /:|"|'|\n|#|\{|\}|\[|\]|>|&|\*|\?|\||\s$/.test(str) ||
    str === '' ||
    str === 'true' ||
    str === 'false' ||
    str === 'null' ||
    !isNaN(Number(str))
  ) {
    return `'${str.replace(/'/g, "''")}'`;
  }
  return str;
}

function buildGraphYaml(
  engine: GraphEngine,
  pieces?: Map<string, any>,
  flows?: Map<string, any>,
): string {
  const nodes = engine.getAllNodes();
  const edges = engine.getAllEdges();

  // ── Pieces ────────────────────────────────────────────
  const pieceLines = nodes.map(n => {
    const pieceData = pieces?.get(n.id);
    const does = pieceData?.does ?? n.properties?.does ?? `${n.type} piece`;

    // Strip 'does' (and any other top-level-only fields) from properties
    const props = { ...(n.properties ?? {}) };
    delete props.does;
    const hasProps = Object.keys(props).length > 0;

    let y = `  - id: ${n.id}\n    type: ${n.type}\n    does: ${yamlQuote(does)}`;
    if (hasProps) {
      y += `\n    properties:\n${yamlProperties(props, 6)}`;
    }
    return y;
  }).join('\n');

  // ── Flows ─────────────────────────────────────────────
  // Group edges by scope → flow entries with connections
  const scopeGroups = new Map<string, EngineEdge[]>();
  for (const e of edges) {
    const scope = e.scope ?? 'default';
    if (!scopeGroups.has(scope)) scopeGroups.set(scope, []);
    scopeGroups.get(scope)!.push(e);
  }

  const flowLines = [...scopeGroups.entries()].map(([scope, scopeEdges]) => {
    const flowData = flows?.get(scope);
    const flowDoes = flowData?.does ?? `${scope} flow`;

    const connLines = scopeEdges.map(e => {
      const parts: string[] = [];
      parts.push(`from: ${e.from}`);
      parts.push(`to: ${e.to}`);
      const carries = e.properties?.carries;
      if (carries) parts.push(`carries: ${yamlQuote(carries)}`);
      const on = e.properties?.on;
      if (on) parts.push(`on: ${yamlQuote(on)}`);
      const isError = e.properties?.error === true || e.properties?.error === 'true';
      if (isError) parts.push('error: true');
      return `      - { ${parts.join(', ')} }`;
    }).join('\n');

    return `  - name: ${scope}\n    does: ${yamlQuote(flowDoes)}\n    connections:\n${connLines}`;
  }).join('\n');

  const piecesSection = `pieces:\n${pieceLines}`;
  const flowsSection = flowLines.length > 0
    ? `\n\nflows:\n${flowLines}`
    : '';

  return piecesSection + flowsSection;
}

function yamlProperties(obj: Record<string, any>, indent: number): string {
  const prefix = ' '.repeat(indent);
  return Object.entries(obj)
    .map(([key, value]) => {
      if (typeof value === 'string') return `${prefix}${key}: ${yamlQuote(value)}`;
      if (typeof value === 'number' || typeof value === 'boolean') return `${prefix}${key}: ${value}`;
      if (Array.isArray(value)) {
        if (value.length === 0) return `${prefix}${key}: []`;
        const items = value.map(v => typeof v === 'string' ? ` ${yamlQuote(v)}` : `\n${' '.repeat(indent + 2)}${JSON.stringify(v)}`);
        return `${prefix}${key}:${value.every(v => typeof v === 'string') ? items.join(',') : items.join('')}`;
      }
      if (typeof value === 'object' && value !== null) {
        const inner = yamlProperties(value, indent + 2);
        return `${prefix}${key}:\n${inner}`;
      }
      return `${prefix}${key}: ${JSON.stringify(value)}`;
    })
    .join('\n');
}
