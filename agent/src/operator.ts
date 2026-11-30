// ============================================================
// OPERATOR — Typed HTTP client for every Vict endpoint
// ============================================================
//
// One class. One method per endpoint. Typed inputs. Structured
// outputs. Errors as values, never thrown.
//
// The agent never formats a request body. The agent never
// parses a raw JSON response. The operator handles all of it.

import type {
  Briefing,
  PieceDef,
  WireDef,
  OperatorEditBatch,
  OperatorEditResult,
  OperatorError,
  OperatorTestResult,
  OperatorExecutionResult,
  OperatorTraceResult,
  OperatorAppState,
  OperatorCheckResult,
  OperatorResumeResult,
  PlaybookCatalog,
  PlaybookEntry,
  GraphPlan,
  BuildPlanResult,
  LanguageSummary,
  LanguageDetail,
  LanguageValidateResult,
} from './types.js';

export class Operator {
  constructor(private baseUrl: string) {
    // Strip trailing slash for clean URL construction
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  // ── Briefing ────────────────────────────────────────────
  // Calls GET /grammar + GET /state and merges into a Briefing.

  async brief(): Promise<Briefing> {
    const [grammar, state] = await Promise.all([
      this.get<any>('/grammar'),
      this.get<OperatorAppState>('/state'),
    ]);

    // Build types from typeDefinitions (rich) or fall back to names only
    const types: Briefing['types'] = {};
    if (grammar.typeDefinitions) {
      for (const t of grammar.typeDefinitions) {
        types[t.name] = t;
      }
    }

    const contracts: Briefing['contracts'] = {};
    if (grammar.contracts) {
      for (const c of grammar.contracts) {
        contracts[c.name] = c;
      }
    }

    const behaviors: Briefing['behaviors'] = {};
    if (grammar.behaviors) {
      for (const b of grammar.behaviors) {
        behaviors[b.name] = b;
      }
    }

    const connections: Briefing['connections'] = [];
    if (grammar.validConnections) {
      for (const [from, to] of grammar.validConnections) {
        connections.push({ from, to });
      }
    }

    return {
      types,
      contracts,
      behaviors,
      connections,
      guide: grammar.guide ?? { procedures: undefined, rules: undefined },
      pieces: state.pieces ?? [],
      stores: state.dataStores ?? {},
      events: state.eventLog ?? [],
    };
  }

  // ── Read operations ─────────────────────────────────────

  async readState(): Promise<OperatorAppState> {
    return this.get<OperatorAppState>('/state');
  }

  async readGraph(): Promise<string> {
    const result = await this.get<{ yaml: string }>('/graph');
    return result.yaml;
  }

  async trace(id: string): Promise<OperatorTraceResult> {
    return this.get<OperatorTraceResult>(`/trace/${encodeURIComponent(id)}`);
  }

  async readEventLog(): Promise<any[]> {
    return this.get<any[]>('/event-log');
  }

  // ── Edit operations ─────────────────────────────────────
  // Convenience methods that build the /edit batch internally.

  async addPiece(piece: PieceDef): Promise<OperatorEditResult> {
    return this.edit({ addPieces: [piece] });
  }

  async addWire(wire: WireDef): Promise<OperatorEditResult> {
    return this.edit({ addWires: [wire] });
  }

  async removePiece(id: string): Promise<OperatorEditResult> {
    return this.edit({ removePieces: [id] });
  }

  async removeWire(from: string, to: string): Promise<OperatorEditResult> {
    // Resolve the real edge ID via trace — the engine auto-generates
    // IDs like __edge_N__ that don't match the from->to pattern.
    const traceResult = await this.trace(from);

    // Handle trace error (e.g., node not found)
    if ((traceResult as any)._operatorError || traceResult.error) {
      return {
        applied: false,
        changes: { added: [], removed: [] },
        errors: [{ message: `No wire found from "${from}" to "${to}" — source node not found` }],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      };
    }

    const edge = traceResult.edges.find(
      e => e.from === from && e.to === to,
    );

    if (!edge) {
      return {
        applied: false,
        changes: { added: [], removed: [] },
        errors: [{ message: `No wire found from "${from}" to "${to}"` }],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      };
    }

    // Send the real edge ID directly to the engine
    const engineBatch = { add: [] as any[], remove: [{ type: 'edge' as const, id: edge.id }] };
    const raw = await this.post<any>('/edit', engineBatch);

    const errors: OperatorError[] = (raw.errors ?? []).map((e: any) => ({
      message: e.message,
      piece: e.nodeId,
      wire: e.edgeId,
    }));

    return {
      applied: raw.applied ?? false,
      changes: raw.changes ?? { added: [], removed: [] },
      errors,
      warnings: (raw.warnings ?? []).map((w: any) => ({
        message: w.message,
        piece: w.nodeId,
        wire: w.edgeId,
      })),
      state: raw.state ?? { storesPreserved: false, gatesPreserved: false, joinsPreserved: false },
    };
  }

  /** Raw /edit access for complex batch operations */
  async edit(batch: OperatorEditBatch): Promise<OperatorEditResult> {
    // Resolve { from, to } pairs to real edge IDs before building the batch.
    // The engine auto-generates edge IDs like __edge_N__ that don't match
    // the from->to pattern, so we must look them up via trace.
    let resolvedEdgeIds: string[] = [];
    if (batch.removeWires && batch.removeWires.length > 0) {
      resolvedEdgeIds = await this.resolveEdgeIds(batch.removeWires);
    }

    const engineBatch = this.toEngineBatch(batch, resolvedEdgeIds);
    const raw = await this.post<any>('/edit', engineBatch);

    // Map engine ValidationError → OperatorError
    const errors: OperatorError[] = (raw.errors ?? []).map((e: any) => ({
      message: e.message,
      piece: e.nodeId,
      wire: e.edgeId,
    }));

    const warnings: OperatorError[] = (raw.warnings ?? []).map((w: any) => ({
      message: w.message,
      piece: w.nodeId,
      wire: w.edgeId,
    }));

    return {
      applied: raw.applied ?? false,
      changes: raw.changes ?? { added: [], removed: [] },
      errors,
      warnings,
      state: raw.state ?? { storesPreserved: false, gatesPreserved: false, joinsPreserved: false },
    };
  }

  // ── Test + execution ────────────────────────────────────

  async test(id: string, payload: any): Promise<OperatorTestResult> {
    const raw = await this.post<any>(`/test/${encodeURIComponent(id)}`, { payload });

    // Map engine Target → operator Target (add condition)
    const targets = (raw.targets ?? []).map((t: any) => ({
      edgeId: t.edgeId,
      condition: t.condition ?? null,
      payload: t.payload,
    }));

    return {
      pieceId: raw.pieceId ?? id,
      output: raw.output,
      targets,
      contract: raw.contract ?? { declared: '', valid: true },
      sideEffects: raw.sideEffects ?? 'internal-only',
      duration: raw.duration ?? 0,
      error: raw.error,
    };
  }

  async execute(nodeId: string, payload: any): Promise<OperatorExecutionResult> {
    const raw = await this.post<any>('/execute', { nodeId, payload });
    return {
      success: raw.success ?? false,
      suspended: raw.suspended ?? false,
      suspendedAt: raw.suspendedAt,
      events: raw.events ?? [],
      grammarEvents: raw.grammarEvents ?? [],
      errors: raw.errors ?? [],
      duration: raw.duration ?? 0,
    };
  }

  async check(blueprintYaml: string): Promise<OperatorCheckResult> {
    const raw = await this.post<any>('/check', { yaml: blueprintYaml });
    return {
      success: raw.success ?? false,
      errors: raw.errors ?? [],
      nodeCount: raw.nodeCount ?? 0,
      edgeCount: raw.edgeCount ?? 0,
    };
  }

  // ── Gate resume ─────────────────────────────────────────

  async resumeGate(gateId: string, payload: any, condition?: string): Promise<OperatorResumeResult> {
    const raw = await this.post<any>(`/resume/${encodeURIComponent(gateId)}`, {
      payload,
      condition,
    });
    return {
      resumed: raw.resumed ?? false,
      gateId: raw.gateId ?? gateId,
      branch: raw.branch,
      events: raw.events ?? [],
      error: raw.error,
    };
  }

  // ── Event log ───────────────────────────────────────────

  async clearEventLog(): Promise<void> {
    await this.delete('/event-log');
  }

  async resetGraph(): Promise<{ removedNodes: number; removedEdges: number }> {
    return this.post<any>('/reset', {});
  }

  // ── Playbook methods ─────────────────────────────────────

  async playbooks(): Promise<PlaybookCatalog> {
    const result = await this.get<PlaybookCatalog>('/playbooks');
    if ((result as any)._operatorError) {
      return [];
    }
    return result;
  }

  async playbook(name: string): Promise<PlaybookEntry> {
    const result = await this.get<PlaybookEntry>(`/playbooks/${encodeURIComponent(name)}`);
    if ((result as any)._operatorError) {
      // The HTTP body is JSON like {"error":"Playbook not found: ..."}
      // Extract the clean message to avoid double-encoding
      const raw = (result as any).message ?? `Playbook not found: ${name}`;
      let cleanMessage = raw;
      try {
        const parsed = JSON.parse(raw);
        cleanMessage = parsed.error ?? raw;
      } catch {
        // Not JSON — use as-is
      }
      throw new Error(cleanMessage);
    }
    return result;
  }

  /**
   * Fetches a playbook and applies a variant to produce a merged graph.
   * The agent fills in ${variables} and choices, then calls buildPlan.
   */
  async playbookWithVariant(name: string, variantName: string): Promise<PlaybookEntry & { variantApplied: string }> {
    const entry = await this.playbook(name);

    const variant = entry.variants.find(v => v.name === variantName);
    if (!variant) {
      throw new Error(`Variant "${variantName}" not found in playbook "${name}". Available: ${entry.variants.map(v => v.name).join(', ')}`);
    }

    // Apply variant changes to produce merged graph
    const mergedPieces = [...entry.graph.pieces];
    const mergedWires = [...entry.graph.wires];

    for (const change of variant.changes) {
      // Apply removes
      if (change.remove) {
        if (change.remove.piece) {
          const idx = mergedPieces.findIndex(p => p.id === change.remove!.piece);
          if (idx !== -1) mergedPieces.splice(idx, 1);
        }
        if (change.remove.wire) {
          const idx = mergedWires.findIndex(w =>
            w.from === change.remove!.wire!.from && w.to === change.remove!.wire!.to
          );
          if (idx !== -1) mergedWires.splice(idx, 1);
        }
      }
      // Apply adds
      if (change.add) {
        if (change.add.pieces) mergedPieces.push(...change.add.pieces);
        if (change.add.wires) mergedWires.push(...change.add.wires);
      }
    }

    // Prune choices that reference removed piece variables.
    // Choices follow the convention: "${variableName}: question text"
    // If a variant removed a piece with id "${variableName}", its choice is stale.
    // Free-text choices (not starting with "${") are always kept.
    const survivingPieceIds = new Set(mergedPieces.map(p => p.id));
    const mergedChoices = entry.choices.filter(choice => {
      const match = choice.match(/^\$\{([^}]+)\}/);
      if (!match) return true; // free-text choice — always keep
      return survivingPieceIds.has(`\${${match[1]}}`);
    });

    return {
      ...entry,
      graph: { pieces: mergedPieces, wires: mergedWires },
      choices: mergedChoices,
      variantApplied: variantName,
    };
  }

  async buildPlan(plan: GraphPlan): Promise<BuildPlanResult> {
    // Validate sourcePlaybook if provided — error, not warning
    if (plan.sourcePlaybook) {
      try {
        await this.playbook(plan.sourcePlaybook);
      } catch {
        return {
          pieces: [],
          wires: [],
          allApplied: false,
          warnings: [],
          errors: [`Source playbook "${plan.sourcePlaybook}" not found. Plan not applied.`],
        };
      }
    }

    // Convert GraphPlan to an OperatorEditBatch
    const batch: OperatorEditBatch = {
      addPieces: plan.pieces,
      addWires: plan.wires,
    };

    const editResult = await this.edit(batch);

    // Map edit result to BuildPlanResult
    const pieceResults: BuildPlanResult['pieces'] = plan.pieces.map(p => {
      const added = editResult.changes.added.includes(p.id);
      const error = editResult.errors.find(e => e.piece === p.id);
      return {
        id: p.id,
        success: added,
        error: error?.message,
      };
    });

    const wireResults: BuildPlanResult['wires'] = plan.wires.map(w => {
      // Wires don't have a stable ID in edit results, so we check
      // if the batch was applied and look for errors
      const wireError = editResult.errors.find(e =>
        e.message?.includes(w.from) || e.message?.includes(w.to)
      );
      return {
        from: w.from,
        to: w.to,
        success: editResult.applied && !wireError,
        error: wireError?.message,
      };
    });

    const result: BuildPlanResult = {
      pieces: pieceResults,
      wires: wireResults,
      allApplied: editResult.applied,
    };
    return result;
  }

  // ── Language methods ──────────────────────────────────────

  async languages(): Promise<LanguageSummary[]> {
    const result = await this.get<{ languages: LanguageSummary[] }>('/language');
    if ((result as any)._operatorError) {
      return [];
    }
    return result.languages ?? [];
  }

  async language(id: string): Promise<LanguageDetail> {
    const result = await this.get<LanguageDetail>(`/language/${encodeURIComponent(id)}`);
    if ((result as any)._operatorError) {
      const raw = (result as any).message ?? `Language not found: ${id}`;
      let cleanMessage = raw;
      try {
        const parsed = JSON.parse(raw);
        cleanMessage = parsed.error ?? raw;
      } catch {
        // Not JSON — use as-is
      }
      throw new Error(cleanMessage);
    }
    return result;
  }

  async languageValidate(yaml: string): Promise<LanguageValidateResult> {
    const raw = await this.post<any>('/language/validate', { yaml });
    if ((raw as any)._operatorError) {
      return {
        valid: false,
        types: [],
        errors: [{ message: (raw as any).message ?? 'Validation request failed' }],
        warnings: [],
      };
    }
    return {
      valid: raw.valid ?? false,
      types: raw.types ?? [],
      errors: raw.errors ?? [],
      warnings: raw.warnings ?? [],
    };
  }

  // ── HTTP primitives ─────────────────────────────────────

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`);
    if (!res.ok) {
      const body = await res.text();
      return { _operatorError: true, status: res.status, message: body } as any;
    }
    return res.json() as Promise<T>;
  }

  private async post<T>(path: string, body: any): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      return { _operatorError: true, status: res.status, message: text } as any;
    }
    return res.json() as Promise<T>;
  }

  private async delete(path: string): Promise<void> {
    await fetch(`${this.baseUrl}${path}`, { method: 'DELETE' });
  }

  // ── Edge ID resolution ──────────────────────────────────
  // Resolves { from, to } pairs to real engine edge IDs via trace.
  // The engine auto-generates edge IDs (e.g., __edge_5__) that
  // don't match a simple from->to pattern.

  private async resolveEdgeIds(pairs: Array<{ from: string; to: string }>): Promise<string[]> {
    const edgeIds: string[] = [];

    for (const { from, to } of pairs) {
      const traceResult = await this.trace(from);

      // Skip if trace returned an error (node not found)
      if ((traceResult as any)._operatorError || traceResult.error) continue;

      const edge = traceResult.edges.find(
        e => e.from === from && e.to === to,
      );
      if (edge) {
        edgeIds.push(edge.id);
      }
    }

    return edgeIds;
  }

  // ── Batch conversion ────────────────────────────────────
  // Converts OperatorEditBatch → engine's EditBatch format

  private toEngineBatch(batch: OperatorEditBatch, resolvedEdgeIds?: string[]): any {
    const add: any[] = [];
    const remove: any[] = [];

    if (batch.addPieces) {
      for (const piece of batch.addPieces) {
        const { id, type, does, input, output, handler, behavior, properties, ...rest } = piece;
        const nodeProps: Record<string, any> = {
          does,
          ...properties,
          ...rest,
        };
        if (input) nodeProps.input = input;
        if (output) nodeProps.output = output;
        if (handler) nodeProps.handler = handler;
        if (behavior) {
          // Handle both nested {type, fields:{...}} and flat {type, url, method, ...} formats
          // The flat format is what build-plan sends (matching the consumption guide's --behavior syntax)
          if (behavior.fields) {
            nodeProps.behavior = behavior.type;
            for (const [key, value] of Object.entries(behavior.fields)) {
              nodeProps[key] = value;
            }
          } else {
            const { type, ...rest } = behavior as any;
            nodeProps.behavior = type;
            for (const [key, value] of Object.entries(rest)) {
              if (key !== 'type') {
                nodeProps[key] = value;
              }
            }
          }
        }

        add.push({ id, type, properties: nodeProps });
      }
    }

    if (batch.addWires) {
      for (const wire of batch.addWires) {
        const edgeProps: Record<string, any> = {
          carries: wire.carries,
        };
        if (wire.error) edgeProps.error = true;
        if (wire.condition) edgeProps.on = wire.condition;
        if (wire.on) edgeProps.on = wire.on;

        add.push({
          from: wire.from,
          to: wire.to,
          properties: edgeProps,
          scope: wire.flow ?? null,
        });
      }
    }

    if (batch.removePieces) {
      for (const id of batch.removePieces) {
        remove.push({ type: 'node', id });
      }
    }

    // Use resolved edge IDs (looked up via trace) instead of
    // constructing from->to which doesn't match the engine's format.
    if (resolvedEdgeIds) {
      for (const id of resolvedEdgeIds) {
        remove.push({ type: 'edge', id });
      }
    }

    return { add, remove };
  }
}
