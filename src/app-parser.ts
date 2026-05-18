// ============================================================
// APP.YAML PARSER — Reads multi-grammar app declarations
// ============================================================

import yaml from 'js-yaml';

// ── Types ───────────────────────────────────────────────────

export interface ParsedApp {
  app: {
    name: string;
    description: string;
  };
  grammars: GrammarEntry[];
  blueprints: BlueprintEntry[];
  crossConnections: CrossConnection[];
}

export interface GrammarEntry {
  id: string;
  file: string;
}

export interface BlueprintEntry {
  grammar: string;
  file: string;
}

export interface CrossConnection {
  from: string;   // "grammarId.type"
  to: string;     // "grammarId.type"
}

// ── YAML Shape ──────────────────────────────────────────────

interface YamlApp {
  app: { name: string; description?: string };
  grammars: { id: string; file: string }[];
  blueprints: { grammar: string; file: string }[];
  'cross-connections'?: { from: string; to: string }[];
}

// ── parseAppYaml ────────────────────────────────────────────

export function parseAppYaml(yamlString: string): ParsedApp {
  const raw = yaml.load(yamlString) as YamlApp;

  if (!raw?.app) {
    throw new Error('Invalid app.yaml: missing "app" key');
  }

  if (!raw.grammars || raw.grammars.length === 0) {
    throw new Error('Invalid app.yaml: must declare at least one grammar');
  }

  if (!raw.blueprints || raw.blueprints.length === 0) {
    throw new Error('Invalid app.yaml: must declare at least one blueprint');
  }

  // Check for duplicate grammar IDs
  const grammarIds = new Set<string>();
  for (const g of raw.grammars) {
    if (!g.id) throw new Error('Invalid app.yaml: grammar missing "id"');
    if (!g.file) throw new Error(`Invalid app.yaml: grammar "${g.id}" missing "file"`);
    if (grammarIds.has(g.id)) {
      throw new Error(`Invalid app.yaml: duplicate grammar ID "${g.id}"`);
    }
    grammarIds.add(g.id);
  }

  // Check blueprint references
  for (const bp of raw.blueprints) {
    if (!bp.grammar) throw new Error('Invalid app.yaml: blueprint missing "grammar"');
    if (!bp.file) throw new Error(`Invalid app.yaml: blueprint for "${bp.grammar}" missing "file"`);
    if (!grammarIds.has(bp.grammar)) {
      throw new Error(`Invalid app.yaml: blueprint references unknown grammar "${bp.grammar}"`);
    }
  }

  // Parse cross-connections
  const crossConnections: CrossConnection[] = (raw['cross-connections'] ?? []).map(cc => {
    if (!cc.from || !cc.to) {
      throw new Error('Invalid app.yaml: cross-connection missing "from" or "to"');
    }

    // Validate grammarId.type format
    for (const ref of [cc.from, cc.to]) {
      const parts = ref.split('.');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`Invalid app.yaml: cross-connection "${ref}" must be "grammarId.type" format`);
      }
      if (!grammarIds.has(parts[0])) {
        throw new Error(`Invalid app.yaml: cross-connection references unknown grammar "${parts[0]}"`);
      }
    }

    return { from: cc.from, to: cc.to };
  });

  return {
    app: {
      name: raw.app.name ?? '',
      description: raw.app.description ?? '',
    },
    grammars: raw.grammars.map(g => ({ id: g.id, file: g.file })),
    blueprints: raw.blueprints.map(bp => ({ grammar: bp.grammar, file: bp.file })),
    crossConnections,
  };
}
