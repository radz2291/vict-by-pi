// ============================================================
// DEMO APP TEST — Validate layout.yaml + blueprint.yaml
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseLayoutBlueprint } from '../src/parser.js';
import { validateLayoutBlueprint } from '../src/validators.js';
import { createLayoutEntry } from '../src/boot-factory.js';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = resolve(__dirname, '../../ara-studio');

describe('ARA Studio Demo App', () => {

  it('parses layout.yaml successfully', () => {
    const yaml = readFileSync(resolve(DEMO_DIR, 'layout.yaml'), 'utf-8');
    const result = parseLayoutBlueprint(yaml);

    expect(result.app.name).toBe('Vict Studio');
    expect(result.screens).toHaveLength(3);

    // Focus layout
    const focus = result.screens.find(s => s.id === 'focus')!;
    expect(focus).toBeDefined();
    expect(focus.root.direction).toBe('row');
    expect(focus.root.children).toHaveLength(3);
    expect(focus.overlays).toHaveLength(1);
    expect(focus.overlays[0].id).toBe('conversations');

    // Studio layout
    const studio = result.screens.find(s => s.id === 'studio')!;
    expect(studio).toBeDefined();
    expect(studio.root.direction).toBe('column');
    expect(studio.overlays).toHaveLength(1);
    expect(studio.overlays[0].id).toBe('activity');

    // Timeline layout
    const timeline = result.screens.find(s => s.id === 'timeline')!;
    expect(timeline).toBeDefined();
    expect(timeline.root.direction).toBe('column');
  });

  it('validates layout.yaml against app-flow pieces', () => {
    const yaml = readFileSync(resolve(DEMO_DIR, 'layout.yaml'), 'utf-8');
    const result = parseLayoutBlueprint(yaml);

    const pieces = [
      'agent-chat', 'workspace-chat', 'workspace-output', 'workspace-research', 'context-info',
      'context-files', 'activity-feed', 'tool-chain', 'session-browser', 'timeline-view',
      'msg-input',
    ].map(id => ({ id }));

    const pool = new Map(pieces.map(p => [p.id, p]));
    const validation = validateLayoutBlueprint(result.screens, pool);

    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
  });

  it('creates a layout entry from layout.yaml', () => {
    const yaml = readFileSync(resolve(DEMO_DIR, 'layout.yaml'), 'utf-8');

    // Companion grammar pieces that the layout references
    const companionPieces = [
      { id: 'agent-chat', type: 'output' },
      { id: 'workspace-chat', type: 'output' },
      { id: 'workspace-output', type: 'output' },
      { id: 'workspace-research', type: 'output' },
      { id: 'context-info', type: 'output' },
      { id: 'context-files', type: 'output' },
      { id: 'activity-feed', type: 'output' },
      { id: 'tool-chain', type: 'output' },
      { id: 'session-browser', type: 'output' },
      { id: 'timeline-view', type: 'output' },
      { id: 'msg-input', type: 'input' },
    ];

    const entry = createLayoutEntry({ layoutYaml: yaml, companionPieces });

    expect(entry.grammar.id).toBe('layout');
    expect(entry.screens).toHaveLength(3);
    expect(entry.parsedBlueprint.engine.nodes).toHaveLength(0);
    expect(entry.parsedBlueprint.engine.edges).toHaveLength(0);
  });
});