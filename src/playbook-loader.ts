// ============================================================
// PLAYBOOK LOADER — Scans language module dirs for playbooks
// ============================================================
//
// At boot, scans configured directories for playbooks/ folders,
// parses all YAML files, and returns a PlaybookStore indexed
// by name. The store is served via HTTP endpoints.

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import yaml from 'js-yaml';
import type { PlaybookCatalogEntry, PlaybookEntry, PlaybookVariantChange } from './types.js';

// ── Playbook Store ──────────────────────────────────────────

export interface PlaybookStore {
  /** Returns the lightweight catalog for all loaded playbooks */
  catalog(): PlaybookCatalogEntry[];

  /** Returns the full entry for a playbook by name, or null */
  get(name: string): PlaybookEntry | null;

  /** All loaded playbook names */
  names(): string[];
}

// ── loadPlaybooks() ─────────────────────────────────────────
//
// Scans an array of directory paths for playbooks/*.yaml files,
// parses them all, and returns a PlaybookStore.

export function loadPlaybooks(dirs: string[]): PlaybookStore {
  const entries = new Map<string, PlaybookEntry>();

  for (const dir of dirs) {
    const playbookDir = join(dir, 'playbooks');
    if (!existsSync(playbookDir)) continue;

    const files = readdirSync(playbookDir)
      .filter(f => f.endsWith('.yaml') || f.endsWith('.yml'));

    for (const file of files) {
      const filePath = join(playbookDir, file);
      const content = readFileSync(filePath, 'utf-8');
      const parsed = yaml.load(content);

      // Each YAML file contains an array of playbook entries
      if (!Array.isArray(parsed)) continue;

      for (const entry of parsed) {
        if (!entry || typeof entry !== 'object' || !entry.name) continue;

        const playbook: PlaybookEntry = {
          name: entry.name,
          tags: entry.tags ?? [],
          when: typeof entry.when === 'string' ? entry.when : '',
          reasoning: typeof entry.reasoning === 'string' ? entry.reasoning : '',
          graph: normalizeGraph(entry.graph),
          choices: Array.isArray(entry.choices) ? entry.choices : [],
          variants: normalizeVariants(entry.variants),
        };

        entries.set(playbook.name, playbook);
      }
    }
  }

  return {
    catalog(): PlaybookCatalogEntry[] {
      return [...entries.values()].map(e => ({
        name: e.name,
        tags: e.tags,
        when: e.when,
      }));
    },

    get(name: string): PlaybookEntry | null {
      return entries.get(name) ?? null;
    },

    names(): string[] {
      return [...entries.keys()];
    },
  };
}

// ── Helpers ─────────────────────────────────────────────────

function normalizeGraph(graph: any): PlaybookEntry['graph'] {
  if (!graph || typeof graph !== 'object') {
    return { pieces: [], wires: [] };
  }
  return {
    pieces: Array.isArray(graph.pieces) ? graph.pieces : [],
    wires: Array.isArray(graph.wires) ? graph.wires : [],
  };
}

function normalizeVariants(variants: any): PlaybookEntry['variants'] {
  if (!Array.isArray(variants)) return [];
  return variants.map((v: any) => ({
    name: v.name ?? '',
    when: v.when ?? '',
    changes: Array.isArray(v.changes) ? v.changes.map(normalizeChange) : [],
  }));
}

function normalizeChange(change: any): PlaybookVariantChange {
  const result: PlaybookVariantChange = {};
  if (change.remove) {
    result.remove = {
      piece: change.remove.piece,
      wire: change.remove.wire,
    };
  }
  if (change.add) {
    result.add = {
      pieces: Array.isArray(change.add.pieces) ? change.add.pieces : [],
      wires: Array.isArray(change.add.wires) ? change.add.wires : [],
    };
  }
  return result;
}

// ── Composition Guide ────────────────────────────────────────
//
// Hints for how to combine playbooks. Returned alongside the
// catalog so agents can compose multiple patterns.

export interface CompositionHint {
  combine: string[];
  when: string;
  hint: string;
}

export const COMPOSITION_GUIDE: CompositionHint[] = [
  {
    combine: ['passthrough-pipeline', 'error-to-local-store'],
    when: 'pipeline steps need error storage',
    hint: 'Add an error wire from the failing step to a function with write behavior targeting a local store.',
  },
  {
    combine: ['passthrough-pipeline', 'error-to-external-service'],
    when: 'pipeline steps need external error reporting',
    hint: 'Add an error wire from the failing step to a function with call behavior targeting an external API.',
  },
  {
    combine: ['passthrough-pipeline', 'error-to-local-store', 'error-to-external-service'],
    when: 'different steps need different error strategies',
    hint: 'Use the pipeline-with-per-step-errors variant, then attach error-to-local-store to validation errors and error-to-external-service to transform errors.',
  },
  {
    combine: ['search-with-external-api', 'send-notification'],
    when: 'search results should trigger a notification',
    hint: 'Connect the search output to the notification format-message piece.',
  },
  {
    combine: ['human-approval', 'send-notification'],
    when: 'approval results should trigger notifications',
    hint: 'Connect on-approved or on-rejected to the notification format-message piece.',
  },
];
