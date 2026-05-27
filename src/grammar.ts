// ============================================================
// GRAMMAR — SupabaseGrammar (BootableGrammar implementation)
// ============================================================
//
// The language module that plugs into the Vict engine.
// Implements BootableGrammar lifecycle: preBoot → boot → processNode.
// Delegates to individual processor files per type.

import { readFileSync } from 'fs';
import { parseGrammar, validateEdge, validateGraph } from '@vict/grammar';
import type {
  GrammarDefinition, EngineNode, EngineEdge, ProcessResult,
  ErrorResult, ValidationResult, BootableGrammar, GrammarBootData,
  GrammarSchema,
} from '@vict/engine';
import type { LanguageFactoryConfig, LanguageFactoryResult } from '@vict/grammar';
import type { SupabasePiece, SupabaseContext } from './types.js';
import { createClient } from './client.js';
import { processQuery } from './processors/query.js';
import { processMutation } from './processors/mutation.js';
import { processRealtime } from './processors/realtime.js';
import { processAuthHook } from './processors/auth-hook.js';
import { processStorage } from './processors/storage.js';

// Read and parse grammar.yaml at module load time
const grammarYaml = readFileSync(new URL('../grammar.yaml', import.meta.url), 'utf-8');
const grammarData = parseGrammar(grammarYaml);

export class SupabaseGrammar implements BootableGrammar {
  readonly id = 'supabase';
  readonly types = grammarData.types.map(t => t.name);
  readonly validConnections = grammarData.validConnections;

  // State populated during boot
  pieces = new Map<string, SupabasePiece>();
  private getOutgoingFn: (nodeId: string) => EngineEdge[] = () => [];
  private clientRef: any = null;
  private offlineRef = true;
  private _emitEvent: (event: any) => void = () => {};
  /** Language config from app.yaml (set by factory) */
  config: Record<string, any> = {};

  // ── BootableGrammar lifecycle ───────────────────────────────

  preBoot(data: GrammarBootData): void {
    for (const piece of (data.pieces ?? [])) {
      this.pieces.set(piece.id, piece);
    }
  }

  async boot(data: GrammarBootData, getOutgoing: (nodeId: string) => EngineEdge[]): Promise<void> {
    // Clear and reload (supports re-boot)
    this.pieces.clear();

    for (const piece of (data.pieces ?? [])) {
      this.pieces.set(piece.id, piece);
    }

    this.getOutgoingFn = getOutgoing;

    // Create Supabase client from config
    const clientResult = await createClient(this.config ?? {});
    this.clientRef = clientResult.client;
    this.offlineRef = clientResult.offline;
  }

  // ── GrammarDefinition implementation ───────────────────────

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    return validateEdge(edge, nodes, (id) => this.pieces.get(id), this.validConnections);
  }

  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    return validateGraph(nodes, edges, (id) => this.pieces.get(id), this.validConnections, this.types);
  }

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    const piece = this.pieces.get(node.id);
    if (!piece) {
      const outgoing = this.getOutgoingFn(node.id);
      return { result: payload, targets: outgoing.map(e => ({ edgeId: e.id, payload })) };
    }

    // Build processor context
    const ctx: SupabaseContext = {
      pieces: this.pieces,
      getOutgoing: this.getOutgoingFn,
      getIncoming: (id: string) => [], // not used by Supabase processors
      client: this.clientRef,
      offline: this.offlineRef,
      emitEvent: this._emitEvent,
    };

    switch (piece.type) {
      case 'query':      return processQuery(node, payload, ctx);
      case 'mutation':   return processMutation(node, payload, ctx);
      case 'realtime':   return processRealtime(node, payload, ctx);
      case 'auth-hook':  return processAuthHook(node, payload, ctx);
      case 'storage':    return processStorage(node, payload, ctx);
      default:
        // Unknown type — passthrough to outgoing edges
        return { result: payload, targets: this.getOutgoingFn(node.id).map(e => ({ edgeId: e.id, payload })) };
    }
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    return { action: 'stop' };
  }

  // ── Live edit sync ────────────────────────────────────────

  syncPieces(engineNodes: EngineNode[], addedIds: string[], removedIds: string[]): void {
    const myTypes = new Set(this.types);
    for (const id of removedIds) {
      this.pieces.delete(id);
    }
    for (const node of engineNodes) {
      if (addedIds.includes(node.id) && !this.pieces.has(node.id) && myTypes.has(node.type)) {
        this.pieces.set(node.id, {
          id: node.id,
          type: node.type,
          does: node.properties?.does ?? `Live-edited ${node.type}`,
          properties: node.properties ?? {},
        });
      }
    }
  }

  getSchemaData(): GrammarSchema {
    return {
      id: this.id,
      types: this.types,
      validConnections: this.validConnections,
      typeDefinitions: grammarData.types,
      contracts: grammarData.contracts,
      guide: grammarData.guide,
    };
  }
}

// ── Factory function ────────────────────────────────────────

export async function createLanguage(config: LanguageFactoryConfig): Promise<LanguageFactoryResult> {
  const { parsedBlueprint, config: langConfig } = config;

  const grammar = new SupabaseGrammar();
  grammar.config = langConfig ?? {};

  return { grammar, parsedBlueprint };
}