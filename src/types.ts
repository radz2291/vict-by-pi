// ============================================================
// TYPES — @vict/agent vocabulary
// ============================================================

import type { LoggedEvent } from '@vict/engine';
import type {
  GrammarTypeDefinition,
  ContractDefinition,
  BehaviorDefinition,
  GuideDefinition,
} from '@vict/grammar';

// ── Briefing ────────────────────────────────────────────────

export interface Briefing {
  /** Merged type definitions from all grammars */
  types: Record<string, GrammarTypeDefinition>;

  /** Merged contract definitions from all grammars */
  contracts: Record<string, ContractDefinition>;

  /** Merged behavior definitions from all grammars */
  behaviors: Record<string, BehaviorDefinition>;

  /** Merged connection rules from all grammars + cross-connections */
  connections: ConnectionRule[];

  /** Merged guide sections from all grammars */
  guide: GuideDefinition;

  /** Live pieces from running engine (empty if not running) */
  pieces: any[];

  /** Live store contents from running engine (empty if not running) */
  stores: Record<string, any[]>;

  /** Live events from running engine (empty if not running) */
  events: LoggedEvent[];
}

export interface ConnectionRule {
  from: string;
  to: string;
  crossGrammar?: boolean;
}

export interface LiveState {
  pieces: any[];
  stores: Record<string, any[]>;
  events: LoggedEvent[];
}

// ── Trace ───────────────────────────────────────────────────

export interface TraceResult {
  piece?: {
    id: string;
    type: string;
    properties: Record<string, any>;
  };
  receivesFrom: TraceWire[];
  flowsTo: TraceWire[];
  contains: string[];
  containedBy: string | null;
  storeState: any[] | null;
  error?: string;
}

export interface TraceWire {
  edge: string;
  source: string;
  target?: string;
  scope: string | null;
  condition: string | null;
  error: boolean;
}
