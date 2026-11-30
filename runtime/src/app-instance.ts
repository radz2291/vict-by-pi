// ============================================================
// APP INSTANCE — Factory for creating configured AppInstance
// ============================================================
//
// Builds a full v4-B AppInstance from an engine + grammar.
// Used by boot.ts and multi-boot.ts to avoid duplicating the
// AppInstance assembly logic.

import type { GraphEngine, RuntimeEvent, LoggedEvent, BootableGrammar, EditBatch, EditBatchResult, TestResult, GrammarDefinition, ParsedBlueprintData, EngineEdge } from '@vict/engine';
import { writeFileSync } from 'node:fs';
import type { LanguageStore } from './language-store.js';
import type { AppInstance, MultiAppInstance, ExecutionResult, InspectionResult, Servable, LanguageSummary, LanguageDetail, LanguageValidateResult } from './types.js';

export interface AppInstanceConfig {
  engine: GraphEngine;
  grammar: GrammarDefinition;
  parsedBlueprint?: ParsedBlueprintData;
  checkParser?: (yaml: string) => ParsedBlueprintData;
  grammarEvents?: any[];
  /** Path to blueprint file for edit persistence */
  blueprintPath?: string;
  // For multi-grammar: data layer keyed by grammar ID
  stateManagerMap?: Map<string, any>;
  // For multi-grammar: all sub-grammars
  grammarDefs?: Map<string, GrammarDefinition>;
  // Playbook store loaded at boot
  playbookStore?: import('./playbook-loader.js').PlaybookStore;
}

export function createAppInstance(config: AppInstanceConfig): AppInstance {
  const { engine, grammar, checkParser, stateManagerMap, blueprintPath } = config;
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

      // Snapshot gates before execution so we can detect NEW suspensions
      const gatesBefore = new Set(engine.getSuspendedGates());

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

      const suspendedGates = engine.getSuspendedGates();

      return {
        grammar: grammarSchema,
        pieces,
        flows,
        dataStores,
        eventLog,
        errors,
        suspendedGates,
      };
    },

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

export function toServable(app: AppInstance, playbookStore?: import('./playbook-loader.js').PlaybookStore, languageStore?: LanguageStore): Servable {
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
    playbooks: playbookStore ? () => playbookStore.catalog() : undefined,
    playbook: playbookStore ? (name: string) => playbookStore.get(name) : undefined,
    languages: languageStore ? () => languageStore.list() : undefined,
    language: languageStore ? (id: string) => languageStore.get(id) : undefined,
    languageValidate: languageStore ? (yaml: string) => languageStore.validate(yaml) : undefined,
    resetGraph: () => app.resetGraph(),
    getLayout: app.getLayout ? () => app.getLayout!() : undefined,
  };
}

// ── Multi Servable adapter ────────────────────────────────
// Wraps a MultiAppInstance as a Servable for HTTP serving

export function toMultiServable(app: MultiAppInstance, playbookStore?: import('./playbook-loader.js').PlaybookStore, languageStore?: LanguageStore): Servable {
  return {
    engine: app.engine,
    execute: (nodeId, payload) => app.execute(nodeId, payload),
    inspect: () => app.inspect(),
    check: app.check ? (yaml: string) => app.check!(yaml) : undefined,
    edit: (batch) => app.edit(batch),
    test: (pieceId, payload) => app.test(pieceId, payload),
    getGraph: () => app.getGraph(),
    trace: (pieceId) => app.trace(pieceId),
    resumeGate: (gateId, payload, condition?) => app.resumeGate(gateId, payload, condition),
    playbooks: playbookStore ? () => playbookStore.catalog() : undefined,
    playbook: playbookStore ? (name: string) => playbookStore.get(name) : undefined,
    languages: languageStore ? () => languageStore.list() : undefined,
    language: languageStore ? (id: string) => languageStore.get(id) : undefined,
    languageValidate: languageStore ? (yaml: string) => languageStore.validate(yaml) : undefined,
    resetGraph: () => app.resetGraph(),
    getLayout: app.getLayout ? () => app.getLayout!() : undefined,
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

function buildTrace(app: AppInstance, pieceId: string) {
  // Check if the starting piece exists before walking
  const startNode = app.engine.getNode(pieceId);
  if (!startNode) {
    return {
      pieceId,
      nodes: [],
      edges: [],
      error: `Piece not found: ${pieceId}`,
    };
  }

  const nodes: any[] = [];
  const edges: any[] = [];
  const visited = new Set<string>();

  // Collect incoming edges for the starting piece (not walked by forward traversal)
  const incoming = app.engine.getIncoming(pieceId);
  const incomingNodes = new Set<string>();
  for (const edge of incoming) {
    edges.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      carries: edge.properties?.carries,
      error: edge.properties?.error ?? false,
      on: edge.properties?.on ?? null,
    });
    incomingNodes.add(edge.from);
  }

  // Add source nodes of incoming edges to the nodes list
  for (const sourceId of incomingNodes) {
    const sourceNode = app.engine.getNode(sourceId);
    if (sourceNode) {
      nodes.push({
        id: sourceNode.id,
        type: sourceNode.type,
        properties: sourceNode.properties,
        contracts: {
          input: sourceNode.properties?.input,
          output: sourceNode.properties?.output,
        },
      });
    }
  }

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
        on: edge.properties?.on ?? null,
      });
      walk(edge.to);
    }
  }

  walk(pieceId);

  return { pieceId, nodes, edges };
}
