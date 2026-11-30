// ============================================================
// BRIEFING — Merges grammar data + live state into one response
// ============================================================
//
// One function: brief(grammars, liveState?) → Briefing
// No derivation. No metadata. Read and merge. Return.

import type { ParsedGrammar, CrossConnection } from '@vict/grammar';
import type { Briefing, LiveState, ConnectionRule } from './types.js';

export function brief(
  grammars: ParsedGrammar[],
  liveState?: LiveState,
  crossConnections?: CrossConnection[],
): Briefing {
  return {
    types: mergeTypes(grammars),
    contracts: mergeContracts(grammars),
    behaviors: mergeBehaviors(grammars),
    connections: mergeConnections(grammars, crossConnections),
    guide: mergeGuide(grammars),
    pieces: liveState?.pieces ?? [],
    stores: liveState?.stores ?? {},
    events: liveState?.events ?? [],
  };
}

// ── Mergers ─────────────────────────────────────────────────

function mergeTypes(grammars: ParsedGrammar[]): Briefing['types'] {
  const result: Briefing['types'] = {};
  for (const grammar of grammars) {
    for (const type of grammar.types) {
      result[type.name] = type;
    }
  }
  return result;
}

function mergeContracts(grammars: ParsedGrammar[]): Briefing['contracts'] {
  const result: Briefing['contracts'] = {};
  for (const grammar of grammars) {
    if (grammar.contracts) {
      for (const contract of grammar.contracts) {
        result[contract.name] = contract;
      }
    }
  }
  return result;
}

function mergeBehaviors(grammars: ParsedGrammar[]): Briefing['behaviors'] {
  const result: Briefing['behaviors'] = {};
  for (const grammar of grammars) {
    if (grammar.behaviors) {
      for (const behavior of grammar.behaviors) {
        result[behavior.name] = behavior;
      }
    }
  }
  return result;
}

function mergeConnections(
  grammars: ParsedGrammar[],
  crossConnections?: CrossConnection[],
): ConnectionRule[] {
  const connections: ConnectionRule[] = [];

  for (const grammar of grammars) {
    for (const [from, to] of grammar.validConnections) {
      connections.push({ from, to });
    }
  }

  if (crossConnections) {
    for (const cc of crossConnections) {
      const fromType = cc.from.includes('.') ? cc.from.split('.')[1] : cc.from;
      const toType = cc.to.includes('.') ? cc.to.split('.')[1] : cc.to;
      connections.push({ from: fromType, to: toType, crossGrammar: true });
    }
  }

  return connections;
}

function mergeGuide(grammars: ParsedGrammar[]): Briefing['guide'] {
  const merged: Briefing['guide'] = {
    procedures: undefined,
    rules: undefined,
  };

  const procedures: NonNullable<Briefing['guide']['procedures']> = {};
  const rules: string[] = [];

  for (const grammar of grammars) {
    if (grammar.guide?.procedures) {
      Object.assign(procedures, grammar.guide.procedures);
    }
    if (grammar.guide?.rules) {
      rules.push(...grammar.guide.rules);
    }
  }

  if (Object.keys(procedures).length > 0) {
    merged.procedures = procedures;
  }
  if (rules.length > 0) {
    merged.rules = rules;
  }

  return merged;
}
