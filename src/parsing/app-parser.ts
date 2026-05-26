// ============================================================
// APP.YAML PARSER — Reads multi-grammar app declarations
// ============================================================
//
// Moved from runtime/src/app-parser.ts to @vict/grammar.
// YAML parsing belongs in the grammar package.

import yaml from 'js-yaml';
import type { ParsedApp, CrossConnection, CrossFlow, CrossFlowConnection } from '../types.js';

// ── YAML Shape ──────────────────────────────────────────────

interface YamlApp {
  app: { name: string; description?: string };
  grammars: { id: string; file: string }[];
  blueprints: { grammar: string; file: string }[];
  'cross-connections'?: { from: string; to: string }[];
  'cross-flows'?: YamlCrossFlow[];
}

interface YamlCrossFlow {
  name: string;
  connections: YamlCrossFlowConnection[];
}

interface YamlCrossFlowConnection {
  from: string;
  to: string;
  carries?: string;
  on?: string;
  error?: boolean;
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

  // Parse grammars with package/config
  const grammars = raw.grammars.map(g => ({
    id: g.id,
    file: g.file,
    package: (g as any).package as string | undefined,
    config: (g as any).config as Record<string, any> | undefined,
  }));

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

  // Parse cross-flows (actual cross-language edges)
  const crossFlows: CrossFlow[] = (raw['cross-flows'] ?? []).map(cf => {
    if (!cf.name) {
      throw new Error('Invalid app.yaml: cross-flow missing "name"');
    }
    if (!cf.connections || !Array.isArray(cf.connections)) {
      throw new Error(`Invalid app.yaml: cross-flow "${cf.name}" missing "connections"`);
    }
    return {
      name: cf.name,
      connections: cf.connections.map((c): CrossFlowConnection => {
        if (!c.from || !c.to) {
          throw new Error(`Invalid app.yaml: cross-flow connection missing "from" or "to"`);
        }
        return {
          from: c.from,
          to: c.to,
          carries: c.carries,
          on: c.on,
          error: c.error,
        };
      }),
    };
  });

  return {
    app: {
      name: raw.app.name ?? '',
      description: raw.app.description ?? '',
    },
    grammars: grammars,
    blueprints: raw.blueprints.map(bp => ({ grammar: bp.grammar, file: bp.file })),
    crossConnections,
    crossFlows,
  };
}
