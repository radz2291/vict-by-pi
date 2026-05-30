// ============================================================
// MULTI-BOOT — Boots multi-grammar apps
// ============================================================
//
// One function: bootMulti(config) → MultiAppInstance
// Reads app.yaml, merges pre-built grammars + pre-parsed blueprints,
// runs one engine. Grammar-agnostic.
//
// Uses CombinedValidator, CombinedProcessor, CombinedEditor
// plugged into the engine independently.

import { GraphEngine } from '@vict/engine';
import type { RuntimeEvent, LoggedEvent, GrammarDefinition, EngineNode, EngineEdge, ProcessResult, ErrorResult, ValidationResult, ValidationError, BootableGrammar, EditBatch, EditBatchResult, TestResult } from '@vict/engine';
import { parseAppYaml } from '@vict/grammar';
import type { CrossConnection } from '@vict/grammar';
import { CombinedValidator } from './combined-validator.js';
import { CombinedProcessor } from './combined-processor.js';
import { CombinedEditor } from './combined-editor.js';
import { writeFileSync } from 'node:fs';
import type { MultiBootConfig, MultiAppInstance, ParsedBlueprintData, ExecutionResult, InspectionResult, TraceResult } from './types.js';

// ── Grammar Entry ───────────────────────────────────────────

export interface GrammarEntry {
  /** Pre-built grammar instance */
  grammar: GrammarDefinition;
  /** Pre-parsed blueprint data */
  parsedBlueprint: ParsedBlueprintData;
  /** Parsed layout screens (only for layout/space grammar) */
  screens?: any[];
}

// ── Inline combined grammar ─────────────────────────────────
//
// Builds a GrammarDefinition that delegates to the owning
// grammar for validation, processing, and error handling.
// Cross-grammar connections are validated against declared
// cross-connections from app.yaml.

function buildCombinedGrammar(
  grammarDefs: Map<string, GrammarDefinition>,
  typeOwnership: Map<string, string>,
  mergedValidConnections: [string, string][],
  crossConnections: CrossConnection[]
): GrammarDefinition {
  const allTypes: string[] = [];
  for (const [, grammar] of grammarDefs) {
    allTypes.push(...grammar.types);
  }

  return {
    id: 'combined',
    types: allTypes,
    validConnections: mergedValidConnections,

    validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
      const fromNode = nodes.find(n => n.id === edge.from);
      const toNode = nodes.find(n => n.id === edge.to);
      if (!fromNode || !toNode) return { valid: true, errors: [] };

      const fromGrammarId = typeOwnership.get(fromNode.type);
      const toGrammarId = typeOwnership.get(toNode.type);
      if (!fromGrammarId || !toGrammarId) return { valid: true, errors: [] };

      if (fromGrammarId === toGrammarId) {
        return grammarDefs.get(fromGrammarId)!.validateEdge(edge, nodes);
      }

      const fromType = `${fromGrammarId}.${fromNode.type}`;
      const toType = `${toGrammarId}.${toNode.type}`;
      const allowed = crossConnections.some(
        cc => cc.from === fromType && cc.to === toType
      );

      if (!allowed) {
        return {
          valid: false,
          errors: [{ message: `Cross-grammar connection not allowed: ${fromType} → ${toType}`, edgeId: edge.id }],
        };
      }

      return { valid: true, errors: [] };
    },

    validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
      const errors: ValidationError[] = [];

      for (const [grammarId, grammar] of grammarDefs) {
        const grammarNodes = nodes.filter(n => typeOwnership.get(n.type) === grammarId);
        const grammarNodeIds = new Set(grammarNodes.map(n => n.id));
        const grammarEdges = edges.filter(
          e => grammarNodeIds.has(e.from) || grammarNodeIds.has(e.to)
        );

        const result = grammar.validateGraph(grammarNodes, grammarEdges);
        errors.push(...result.errors);
      }

      const realErrors = errors.filter(e => !e.message.includes('not used'));
      const warnings = errors.filter(e => e.message.includes('not used'));

      return { valid: realErrors.length === 0, errors: [...realErrors, ...warnings] };
    },

    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      const grammarId = typeOwnership.get(node.type);
      if (!grammarId) return { result: payload, targets: [] };
      const grammar = grammarDefs.get(grammarId);
      if (!grammar) return { result: payload, targets: [] };
      return grammar.processNode(node, payload);
    },

    async processError(node: EngineNode, error: any): Promise<ErrorResult> {
      const grammarId = typeOwnership.get(node.type);
      if (!grammarId) return { action: 'stop' };
      const grammar = grammarDefs.get(grammarId);
      if (!grammar) return { action: 'stop' };
      return grammar.processError(node, error);
    },

    getSchemaData() {
      const mergedTypeDefinitions: any[] = [];
      const mergedContracts: any[] = [];
      const mergedBehaviors: any[] = [];
      const mergedGuide: any = { procedures: {}, rules: [] };

      // Pre-compute cross-connection annotations for type definitions
      const crossAnnotations = new Map<string, string[]>(); // type name → cross-language connectsTo annotations
      for (const cc of crossConnections) {
        const [fromLang, fromType] = cc.from.split('.');
        const [toLang, toType] = cc.to.split('.');
        // Outgoing: fromType can connect to toType (other language)
        const fromKey = fromType;
        if (!crossAnnotations.has(fromKey)) crossAnnotations.set(fromKey, []);
        crossAnnotations.get(fromKey)!.push(`${toType} (${toLang})`);
        // Incoming: toType can receive from fromType (other language)
        const toKey = toType;
        if (!crossAnnotations.has(toKey)) crossAnnotations.set(toKey, []);
        crossAnnotations.get(toKey)!.push(`${fromType} (${fromLang}) [incoming]`);
      }

      for (const [grammarId, grammar] of grammarDefs) {
        if (grammar.getSchemaData) {
          const schema = grammar.getSchemaData();
          if (schema.typeDefinitions) {
            for (const td of schema.typeDefinitions) {
              // Annotate with owning language + cross-language connections
              const crossConn = crossAnnotations.get(td.name) ?? [];
              mergedTypeDefinitions.push({
                ...td,
                language: grammarId,
                connectsTo: [...(td.connectsTo ?? []), ...crossConn],
              });
            }
          }
          if (schema.contracts) mergedContracts.push(...schema.contracts);
          if (schema.behaviors) mergedBehaviors.push(...schema.behaviors);
          if (schema.guide) {
            if (schema.guide.procedures) Object.assign(mergedGuide.procedures, schema.guide.procedures);
            if (schema.guide.rules) mergedGuide.rules.push(...schema.guide.rules);
            if (schema.guide['edge-properties']) {
              mergedGuide['edge-properties'] = { ...(mergedGuide['edge-properties'] ?? {}), ...schema.guide['edge-properties'] };
            }
          }
        }
      }

      const hasGuide = Object.keys(mergedGuide.procedures).length > 0 || mergedGuide.rules.length > 0;

      // Build connection details with language context
      const connectionDetails = mergedValidConnections.map(([from, to]) => ({
        from,
        to,
        fromLanguage: typeOwnership.get(from) ?? null,
        toLanguage: typeOwnership.get(to) ?? null,
        crossLanguage: typeOwnership.get(from) !== typeOwnership.get(to),
      }));

      return {
        id: 'combined',
        types: allTypes,
        validConnections: mergedValidConnections,
        connectionDetails,
        typeDefinitions: mergedTypeDefinitions.length > 0 ? mergedTypeDefinitions : undefined,
        contracts: mergedContracts.length > 0 ? mergedContracts : undefined,
        behaviors: mergedBehaviors.length > 0 ? mergedBehaviors : undefined,
        guide: hasGuide ? mergedGuide : undefined,
      };
    },
  };
}

// ── bootMulti() ─────────────────────────────────────────────

export async function bootMulti(config: MultiBootConfig): Promise<MultiAppInstance> {
  // 1. Parse app.yaml
  const app = parseAppYaml(config.appYaml);

  // 2. Collect grammar entries
  const grammarDefs = new Map<string, GrammarDefinition>();
  const typeOwnership = new Map<string, string>();
  const mergedNodes: any[] = [];
  const mergedEdges: any[] = [];
  const bootDataMap = new Map<string, ParsedBlueprintData>();

  for (const grammarEntry of app.grammars) {
    const entry = config.grammars[grammarEntry.id];
    if (!entry) {
      throw new Error(`Missing grammar entry for "${grammarEntry.id}"`);
    }

    const grammar = entry.grammar;
    const parsedBlueprint = entry.parsedBlueprint;

    for (const type of grammar.types) {
      if (typeOwnership.has(type)) {
        const existingOwner = typeOwnership.get(type);
        throw new Error(`Type conflict: "${type}" defined by both "${existingOwner}" and "${grammarEntry.id}"`);
      }
      typeOwnership.set(type, grammarEntry.id);
    }

    if ('preBoot' in grammar && typeof (grammar as BootableGrammar).preBoot === 'function') {
      (grammar as BootableGrammar).preBoot!({
        pieces: parsedBlueprint.pieces,
        flows: parsedBlueprint.flows,
        effects: parsedBlueprint.effects,
      });
    }

    mergedNodes.push(...parsedBlueprint.engine.nodes);
    mergedEdges.push(...parsedBlueprint.engine.edges);

    grammarDefs.set(grammarEntry.id, grammar);
    bootDataMap.set(grammarEntry.id, parsedBlueprint);
  }

  // 2b. Add cross-language edges from app.yaml cross-flows
  for (const crossFlow of app.crossFlows) {
    for (const conn of crossFlow.connections) {
      const edgeId = `${crossFlow.name}:${conn.from}->${conn.to}:0`;
      mergedEdges.push({
        id: edgeId,
        from: conn.from,
        to: conn.to,
        properties: {
          carries: conn.carries ?? `${conn.from}-${conn.to}`,
          ...(conn.on ? { on: conn.on } : {}),
          ...(conn.error ? { error: true } : {}),
        },
        scope: crossFlow.name,
      });
    }
  }

  // 3. Build merged connection rules
  const mergedValidConnections: [string, string][] = [];
  for (const [, grammar] of grammarDefs) {
    mergedValidConnections.push(...grammar.validConnections);
  }
  for (const cc of app.crossConnections) {
    const fromType = cc.from.split('.')[1];
    const toType = cc.to.split('.')[1];
    mergedValidConnections.push([fromType, toType]);
  }

  // 4. Build combined grammar (delegates to owning grammar)
  const combinedGrammar = buildCombinedGrammar(
    grammarDefs,
    typeOwnership,
    mergedValidConnections,
    app.crossConnections
  );

  // 5. Create engine + plug in separate dispatchers
  const engine = new GraphEngine();
  engine.registerGrammar(combinedGrammar);

  // Also set the separate plugs
  engine.setValidator(new CombinedValidator(grammarDefs, typeOwnership, app.crossConnections));
  engine.setProcessor(new CombinedProcessor(grammarDefs, typeOwnership));
  engine.setEditor(new CombinedEditor(grammarDefs, typeOwnership, mergedValidConnections, app.crossConnections));

  // 6. Load merged blueprint
  const loadResult = engine.load({ grammar: 'combined', nodes: mergedNodes, edges: mergedEdges });
  if (!loadResult.success) {
    const errorMessages = loadResult.errors.map((e: any) => `  - ${e.message}`);
    // Add helpful hint for cross-flow format issues
    const hasEdgeNotFound = errorMessages.some(m => m.includes('source node not found') || m.includes('target node not found'));
    if (hasEdgeNotFound) {
      errorMessages.push('  Hint: cross-flow connections use bare piece IDs (e.g. "from: my-piece"), not grammar-qualified IDs (e.g. "from: lang.my-piece")');
    }
    throw new Error(`Merged blueprint load failed:\n${errorMessages.join('\n')}`);
  }

  // 7. Post-load: initialize each grammar
  const bootErrors = new Map<string, string>();
  for (const [grammarId, grammar] of grammarDefs) {
    if ('boot' in grammar && typeof (grammar as BootableGrammar).boot === 'function') {
      const parsedBlueprint = bootDataMap.get(grammarId)!;
      try {
        await (grammar as BootableGrammar).boot!(
          {
            pieces: parsedBlueprint.pieces,
            flows: parsedBlueprint.flows,
            effects: parsedBlueprint.effects,
          },
          (nodeId: string) => engine.getOutgoing(nodeId)
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`  ${grammarId}: boot failed — ${msg}`);
        bootErrors.set(grammarId, msg);
      }
    }
  }

  // 8. Build state manager map
  const stateManagerMap = new Map<string, any>();
  for (const [grammarId, grammar] of grammarDefs) {
    if ('stateManager' in grammar) {
      stateManagerMap.set(grammarId, (grammar as any).stateManager);
    }
  }

  // 9. Collect pieces and flows maps from sub-grammars for graph export
  const piecesMap = new Map<string, any>();
  const flowsMap = new Map<string, any>();
  for (const [, grammar] of grammarDefs) {
    if ('pieces' in grammar) {
      for (const [id, piece] of (grammar as any).pieces) {
        piecesMap.set(id, piece);
      }
    }
    if ('flows' in grammar) {
      for (const [name, flow] of (grammar as any).flows) {
        flowsMap.set(name, flow);
      }
    }
  }

  // 9b. Collect layout screens from grammar entries and grammars
  // Screens come from two sources: the GrammarEntry.screens property
  // (set by createLayoutGrammarEntry) or the grammar.screens property
  // (set by LayoutGrammar after preBoot).
  let layoutScreens: any[] | undefined;
  for (const [grammarId, grammar] of grammarDefs) {
    // Check grammar.screens (LayoutGrammar sets this)
    if ('screens' in grammar && Array.isArray((grammar as any).screens) && (grammar as any).screens.length > 0) {
      layoutScreens = (grammar as any).screens;
      break;
    }
  }
  if (!layoutScreens) {
    // Check entry.screens (from createLayoutGrammarEntry)
    for (const [grammarId] of grammarDefs) {
      const entry = config.grammars[grammarId];
      if (entry && 'screens' in entry && Array.isArray((entry as any).screens) && (entry as any).screens.length > 0) {
        layoutScreens = (entry as any).screens;
        break;
      }
    }
  }

  // 10. Return MultiAppInstance with full feature parity
  return {
    engine,
    grammar: combinedGrammar,
    bootErrors,
    grammarDefs,

    async inject(pieceId: string, payload: any): Promise<void> {
      await engine.inject(pieceId, payload);
    },

    read(grammarId: string, storeId: string): any[] {
      const stateManager = stateManagerMap.get(grammarId);
      if (!stateManager) return [];
      return stateManager.read(storeId);
    },

    onEvent(listener: (event: RuntimeEvent) => void): () => void {
      return engine.onEvent(listener);
    },

    onGrammarEvent(listener: (event: any) => void): () => void {
      const unsubs: (() => void)[] = [];
      for (const [, grammar] of grammarDefs) {
        if ('onEvent' in grammar && typeof (grammar as any).onEvent === 'function') {
          unsubs.push((grammar as any).onEvent(listener));
        }
      }
      return () => { for (const unsub of unsubs) unsub(); };
    },

    describe() {
      return engine.describe();
    },

    getEngineLog() {
      return engine.getEventLog();
    },

    clearLogs() {
      engine.clearEventLog();
    },

    async execute(nodeId: string, payload: any) {
      const engineEvents: LoggedEvent[] = [];
      const capturedGrammarEvents: any[] = [];
      const start = Date.now();

      const unsubEngine = engine.onEvent(e => engineEvents.push(
        { t: Date.now() - start, event: e }
      ));

      // Subscribe to grammar events from all sub-grammars
      const grammarUnsubs: (() => void)[] = [];
      for (const [, grammar] of grammarDefs) {
        if ('onEvent' in grammar && typeof (grammar as any).onEvent === 'function') {
          grammarUnsubs.push((grammar as any).onEvent((e: any) => capturedGrammarEvents.push(e)));
        }
      }

      // Snapshot gates before execution
      const gatesBefore = new Set(engine.getSuspendedGates());

      try {
        await engine.inject(nodeId, payload);
      } catch {
        // inject may throw
      }

      unsubEngine();
      for (const unsub of grammarUnsubs) unsub();

      const errors = engineEvents
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      // Detect suspension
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

    inspect() {
      const grammarSchema = engine.describe();

      const allPieces: any[] = [];
      const allFlows: any[] = [];
      const dataStores: Record<string, any[]> = {};

      // Merge pieces from grammar AND engine (for edit-added pieces)
      // Use a seen set to dedup across grammars — syncPieces may add the same
      // piece to multiple grammars' piece maps
      const grammarPieceIds = new Set<string>();
      const seenPieceIds = new Set<string>();
      for (const [grammarId, grammar] of grammarDefs) {
        if ('pieces' in grammar) {
          for (const [, piece] of (grammar as any).pieces) {
            if (seenPieceIds.has(piece.id)) continue; // Skip cross-grammar duplicates
            seenPieceIds.add(piece.id);
            grammarPieceIds.add(piece.id);
            // Use typeOwnership to determine language (syncPieces may add to wrong grammar)
            const lang = typeOwnership.get(piece.type) ?? grammarId;
            allPieces.push({
              id: piece.id,
              type: piece.type,
              does: piece.does,
              language: lang,
              ...piece.properties,
            });
          }
        }
        if ('flows' in grammar) {
          for (const [, flow] of (grammar as any).flows) {
            allFlows.push({
              name: flow.name,
              does: flow.does,
              connectionCount: flow.connections.length,
            });
          }
        }
        if ('stateManager' in grammar) {
          const snapshot = (grammar as any).stateManager.snapshot();
          Object.assign(dataStores, snapshot);
        }
      }

      // Add engine nodes not in grammar pieces (added via live edits)
      // Use typeOwnership to determine language for edit-added pieces
      const engineNodes = engine.getAllNodes();
      const editPieces = engineNodes
        .filter(n => !grammarPieceIds.has(n.id))
        .map(n => ({
          id: n.id,
          type: n.type,
          language: typeOwnership.get(n.type) ?? undefined,
          ...n.properties,
        }));
      allPieces.push(...editPieces);

      const eventLog = engine.getEventLog();
      const errors = eventLog
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      const suspendedGates = engine.getSuspendedGates();

      return {
        grammar: grammarSchema,
        pieces: allPieces,
        flows: allFlows,
        dataStores,
        eventLog,
        errors,
        suspendedGates,
      };
    },

    edit(batch: EditBatch): EditBatchResult {
      const result = engine.edit(batch);

      // Sync grammar pieces with engine nodes after successful edits
      if (result.applied) {
        for (const [, grammar] of grammarDefs) {
          if ('syncPieces' in grammar && typeof (grammar as any).syncPieces === 'function') {
            (grammar as any).syncPieces(engine.getAllNodes(), result.changes.added, result.changes.removed);
          }
        }
      }

      return result;
    },

    async test(pieceId: string, payload: any): Promise<TestResult> {
      return engine.test(pieceId, payload);
    },

    getGraph(): string {
      return buildGraphYaml(engine, piecesMap, flowsMap);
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

    check(blueprintYaml: string) {
      if (!config.checkParser) {
        throw new Error('check(yaml) not available — provide checkParser in MultiBootConfig');
      }
      const parsed = config.checkParser(blueprintYaml);
      return engine.check(parsed.engine);
    },

    trace(pieceId: string): TraceResult {
      return buildMultiTrace(engine, pieceId);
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

      // Clear all sub-grammar piece/flow maps
      for (const [, grammar] of grammarDefs) {
        if ('pieces' in grammar && (grammar as any).pieces instanceof Map) {
          (grammar as any).pieces.clear();
        }
        if ('flows' in grammar && (grammar as any).flows instanceof Map) {
          (grammar as any).flows.clear();
        }
      }

      // Also clear the merged maps
      piecesMap.clear();
      flowsMap.clear();

      return { removedNodes: nodeCount, removedEdges: edgeCount };
    },

    /** Get layout screens (undefined if no layout grammar loaded) */
    getLayout() {
      return layoutScreens;
    },
  };
}

// ── Helpers ─────────────────────────────────────────────────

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

  const pieceLines = nodes.map(n => {
    const pieceData = pieces?.get(n.id);
    const does = pieceData?.does ?? n.properties?.does ?? `${n.type} piece`;

    const props = { ...(n.properties ?? {}) };
    delete props.does;
    const hasProps = Object.keys(props).length > 0;

    let y = `  - id: ${n.id}\n    type: ${n.type}\n    does: ${yamlQuote(does)}`;
    if (hasProps) {
      y += `\n    properties:\n${yamlProperties(props, 6)}`;
    }
    return y;
  }).join('\n');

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

function buildMultiTrace(engine: GraphEngine, pieceId: string): TraceResult {
  const startNode = engine.getNode(pieceId);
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

  // Collect incoming edges for the starting piece
  const incoming = engine.getIncoming(pieceId);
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

  for (const sourceId of incomingNodes) {
    const sourceNode = engine.getNode(sourceId);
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

    const node = engine.getNode(id);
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

    const outgoing = engine.getOutgoing(id);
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