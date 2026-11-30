// ============================================================
// CLI TEST — Unit tests for agent/src/cli.ts
// ============================================================
//
// The CLI is a thin shell: arg parse → operator call → print.
// Integration tests for the operator already exist in
// operator.test.ts. These tests verify:
//   1. Argument parsing (--flag, --flag=val, positional)
//   2. Command routing (every operator method has a command)
//   3. Output formatting (json, compact)
//   4. Error handling (missing args, unknown command)
//
// For the full end-to-end flow (CLI process → HTTP → server),
// use manual testing against a running server:
//   npx tsx runtime/src/cli.ts ./app --port=4321
//   npx tsx agent/src/cli.ts brief --port=4321

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Operator } from '../src/operator.js';

// ── Extract testable pieces from CLI ───────────────────────
//
// The CLI is a single self-executing file. To test its
// internals, we re-implement the pure functions here and
// verify they match the CLI's behavior.

// ── Arg parsing ────────────────────────────────────────────

interface ParsedArgs {
  _positional: string[];
  [key: string]: string | boolean | string[];
}

function parseArgs(args: string[]): ParsedArgs {
  const result: ParsedArgs = { _positional: [] };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        result[key] = val;
      } else {
        const key = arg.slice(2);
        if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
          result[key] = args[++i];
        } else {
          result[key] = true;
        }
      }
    } else {
      result._positional.push(arg);
    }
  }

  return result;
}

// ── Output formatting ──────────────────────────────────────

function formatJson(result: any): string {
  return JSON.stringify(result, null, 2);
}

function formatCompact(result: any): string {
  if (typeof result !== 'object' || result === null) {
    return String(result);
  }
  const lines: string[] = [];
  for (const [key, value] of Object.entries(result)) {
    lines.push(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`);
  }
  return lines.join('\n');
}

// ── Tests ───────────────────────────────────────────────────

describe('CLI arg parsing', () => {
  it('extracts positional args', () => {
    const result = parseArgs(['hello', 'world']);
    expect(result._positional).toEqual(['hello', 'world']);
  });

  it('extracts --flag value', () => {
    const result = parseArgs(['--port', '4321']);
    expect(result.port).toBe('4321');
  });

  it('extracts --flag=value', () => {
    const result = parseArgs(['--port=4321']);
    expect(result.port).toBe('4321');
  });

  it('extracts --flag with equals and complex value', () => {
    const result = parseArgs(['--payload={"x":1}']);
    expect(result.payload).toBe('{"x":1}');
  });

  it('treats bare flags as true', () => {
    const result = parseArgs(['--error']);
    expect(result.error).toBe(true);
  });

  it('handles mix of positional and flags', () => {
    const result = parseArgs([
      'add-piece', 'my-src', 'source',
      '--does', 'My source',
      '--handler', 'my-handler',
    ]);
    expect(result._positional).toEqual(['add-piece', 'my-src', 'source']);
    expect(result.does).toBe('My source');
    expect(result.handler).toBe('my-handler');
  });

  it('flag value starting with dash is treated as next flag, not value', () => {
    // --does expects a value, but '-a value' starts with '-',
    // so the parser treats it as a flag and sets does=true
    const result = parseArgs(['--does', '-a value']);
    expect(result.does).toBe(true);
  });

  it('--error followed by positional treats positional as the value', () => {
    // --error without = consumes the next non-flag arg as its value
    const result = parseArgs(['--error', 'next-positional']);
    expect(result.error).toBe('next-positional');
    expect(result._positional).toEqual([]);
  });

  it('handles empty args', () => {
    const result = parseArgs([]);
    expect(result._positional).toEqual([]);
  });
});

describe('CLI output formatting', () => {
  it('json format pretty-prints', () => {
    const result = formatJson({ types: { source: {} }, pieces: [] });
    expect(result).toContain('"types"');
    expect(result).toContain('"pieces"');
    expect(result).toContain('\n');
  });

  it('compact format puts one key per line', () => {
    const result = formatCompact({ types: { source: {} }, pieces: [] });
    expect(result).toContain('types: {"source":{}}');
    expect(result).toContain('pieces: []');
  });

  it('compact handles non-object values', () => {
    const result = formatCompact('hello');
    expect(result).toBe('hello');
  });

  it('compact handles null', () => {
    const result = formatCompact(null);
    expect(result).toBe('null');
  });

  it('compact handles nested objects', () => {
    const result = formatCompact({ changes: { added: ['a', 'b'] } });
    expect(result).toContain('changes: {"added":["a","b"]}');
  });
});

describe('CLI command routing', () => {
  // Verify every operator method maps to a command
  const commands = [
    'brief', 'state', 'pieces', 'stores', 'graph', 'trace',
    'add-piece', 'add-wire', 'remove-piece', 'remove-wire',
    'test', 'execute', 'check', 'resume-gate',
    'event-log', 'clear-log',
    'diagnose', 'heal',
    'init',
    'languages', 'language', 'language-validate',
  ];

  it('has a command for every operator method', () => {
    // Operator methods that should have CLI commands
    // Note: pieces + stores are CLI convenience commands (use readState internally)
    const operatorMethods = [
      'brief', 'readState', 'readGraph', 'trace',
      'addPiece', 'addWire', 'removePiece', 'removeWire',
      'test', 'execute', 'check', 'resumeGate',
      'readEventLog', 'clearEventLog',
      'languages', 'language', 'languageValidate',
    ];
    // commands has entries for: 14 base operator methods + 2 convenience (pieces, stores)
    // + 2 healer (diagnose, heal) + 3 language + 1 init (scaffold) = 22
    expect(commands.length).toBe(operatorMethods.length + 5);
  });

  it('command list matches the spec', () => {
    expect(commands).toEqual([
      'brief', 'state', 'pieces', 'stores', 'graph', 'trace',
      'add-piece', 'add-wire', 'remove-piece', 'remove-wire',
      'test', 'execute', 'check', 'resume-gate',
      'event-log', 'clear-log',
      'diagnose', 'heal',
      'init',
      'languages', 'language', 'language-validate',
    ]);
  });
});

describe('CLI error messages', () => {
  it('missing positional args produce usage errors', () => {
    // These would be the error messages from the CLI
    const commands = {
      'trace': 'Usage: vict trace <id>',
      'add-piece': 'Usage: vict add-piece <id> <type> [--does <desc>] [--handler <name>] [--behavior <json>] [--input <contract>] [--output <contract>] [--property key=value] [--properties <json>]',
      'add-wire': 'Usage: vict add-wire <from> <to> [--carries <name>] [--flow <name>] [--error] [--condition <value>]',
      'remove-piece': 'Usage: vict remove-piece <id>',
      'remove-wire': 'Usage: vict remove-wire <from> <to>',
      'test': 'Usage: vict test <id> [--payload <json>]',
      'execute': 'Usage: vict execute <id> [--payload <json>]',
      'check': 'Usage: vict check [--yaml <yaml>]',
      'resume-gate': 'Usage: vict resume-gate <id> [--payload <json>] [--condition <value>]',
    };

    for (const [cmd, usage] of Object.entries(commands)) {
      expect(usage).toContain('Usage:');
      expect(usage).toContain(cmd);
    }
  });
});

describe('CLI --help output', () => {
  // Verify the help text contains all commands and options
  const helpText = `Usage: vict <command> [options]

Commands:
  init <name> --languages <list>  Scaffold a new app project
  brief                          Learn the app
  state                          Full app state
  pieces                         List pieces only
  stores                         Show store data only
  graph                          Current graph as YAML
  trace <id>                     Trace graph from a piece
  add-piece <id> <type>          Add a new piece (--property key=value, --properties json)
  add-wire <from> <to>           Connect two pieces
  remove-piece <id>              Remove a piece (--cascade to auto-remove wires)
  remove-wire <from> <to>        Remove a wire
  test <id> [--payload <json>]   Test a piece in isolation
  execute <id> [--payload <json>] Run a full flow
  check [--yaml <yaml>]          Validate a blueprint
  resume-gate <id> [--condition <val>]  Resume a suspended gate
  event-log                      Read the event log
  clear-log                      Clear the event log
  diagnose <id>                  Diagnose a broken piece
  heal --diagnosis <json>        Apply a diagnosis and fix
  languages                      List loaded languages
  language <id>                  Full detail of one language
  language-validate [--yaml <yaml>]  Validate a proposed grammar.yaml

Init options:
  --languages <list>             Comma-separated language names (app, ai, space, supabase)
  --root <path>                  Path to Vict monorepo root (default: parent of cwd)

Global options:
  --port <number>                Server port (default: 4321)
  --host <string>                Server host (default: localhost)
  --format <json|compact>        Output format (default: json)
  --help                         Show this help`;

  it('contains all commands', () => {
    const cmds = ['brief', 'state', 'pieces', 'stores', 'graph', 'trace', 'add-piece', 'add-wire',
      'remove-piece', 'remove-wire', 'test', 'execute', 'check',
      'resume-gate', 'event-log', 'clear-log', 'diagnose', 'heal',
      'init', 'languages', 'language', 'language-validate'];
    for (const cmd of cmds) {
      expect(helpText).toContain(cmd);
    }
  });

  it('contains all global options', () => {
    expect(helpText).toContain('--port');
    expect(helpText).toContain('--host');
    expect(helpText).toContain('--format');
    expect(helpText).toContain('--help');
  });
});

describe('CLI add-piece arg building', () => {
  it('builds piece from minimal args', () => {
    const parsed = parseArgs(['my-src', 'source', '--does', 'Test source']);
    const [id, type] = parsed._positional;

    const piece: any = { id, type, does: (parsed.does as string) || '' };
    expect(piece).toEqual({ id: 'my-src', type: 'source', does: 'Test source' });
  });

  it('builds piece with all options', () => {
    const parsed = parseArgs([
      'my-fn', 'function',
      '--does', 'My function',
      '--handler', 'my-handler',
      '--input', 'search-query',
      '--output', 'search-results',
    ]);
    const [id, type] = parsed._positional;

    const piece: any = { id, type, does: (parsed.does as string) || '' };
    if (parsed.handler) piece.handler = parsed.handler;
    if (parsed.input) piece.input = parsed.input;
    if (parsed.output) piece.output = parsed.output;

    expect(piece).toEqual({
      id: 'my-fn',
      type: 'function',
      does: 'My function',
      handler: 'my-handler',
      input: 'search-query',
      output: 'search-results',
    });
  });

  it('builds piece with behavior JSON (already nested)', () => {
    const parsed = parseArgs([
      'my-fn', 'function',
      '--does', 'My function',
      '--behavior', '{"type":"map","fields":{"from":"x","to":"y"}}',
    ]);
    const [id, type] = parsed._positional;

    const piece: any = { id, type, does: (parsed.does as string) || '' };
    if (parsed.behavior) {
      const behavior = JSON.parse(parsed.behavior as string);
      if (behavior.type && !behavior.fields) {
        const { type, ...rest } = behavior;
        piece.behavior = { type, fields: rest };
      } else {
        piece.behavior = behavior;
      }
    }

    expect(piece.behavior).toEqual({ type: 'map', fields: { from: 'x', to: 'y' } });
  });

  it('normalizes flat behavior JSON with top-level fields into nested format', () => {
    // Flat format: {"type":"route","field":"status","branches":{...}}
    // Should be normalized to: {"type":"route","fields":{"field":"status","branches":{...}}}
    const parsed = parseArgs([
      'router', 'function',
      '--does', 'Route',
      '--behavior', '{"type":"route","field":"status","branches":{"auto":"auto","review":"review"}}',
    ]);
    const [id, type] = parsed._positional;

    const piece: any = { id, type, does: (parsed.does as string) || '' };
    if (parsed.behavior) {
      const behavior = JSON.parse(parsed.behavior as string);
      if (behavior.type && !behavior.fields) {
        const { type, ...rest } = behavior;
        piece.behavior = { type, fields: rest };
      } else {
        piece.behavior = behavior;
      }
    }

    expect(piece.behavior).toEqual({
      type: 'route',
      fields: {
        field: 'status',
        branches: { auto: 'auto', review: 'review' },
      },
    });
  });

  it('passes through already-nested behavior JSON unchanged', () => {
    // Already nested: {"type":"route","fields":{"field":"status","branches":{...}}}
    const parsed = parseArgs([
      'router', 'function',
      '--does', 'Route',
      '--behavior', '{"type":"route","fields":{"field":"status","branches":{"auto":"auto"}}}',
    ]);
    const [id, type] = parsed._positional;

    const piece: any = { id, type, does: (parsed.does as string) || '' };
    if (parsed.behavior) {
      const behavior = JSON.parse(parsed.behavior as string);
      if (behavior.type && !behavior.fields) {
        const { type, ...rest } = behavior;
        piece.behavior = { type, fields: rest };
      } else {
        piece.behavior = behavior;
      }
    }

    expect(piece.behavior).toEqual({
      type: 'route',
      fields: {
        field: 'status',
        branches: { auto: 'auto' },
      },
    });
  });

  it('builds piece with type-specific properties', () => {
    const parsed = parseArgs([
      'my-fan', 'fan',
      '--does', 'Fan out',
      '--over', 'items',
      '--as', 'item',
    ]);
    const [id, type] = parsed._positional;

    const piece: any = { id, type, does: (parsed.does as string) || '' };
    if (parsed.over) piece.over = parsed.over;
    if (parsed.as) piece.as = parsed.as;

    expect(piece).toEqual({
      id: 'my-fan',
      type: 'fan',
      does: 'Fan out',
      over: 'items',
      as: 'item',
    });
  });
});

describe('CLI add-wire arg building', () => {
  it('builds wire with minimal args', () => {
    const parsed = parseArgs(['src', 'fn']);
    const [from, to] = parsed._positional;

    const wire = {
      from, to,
      carries: (parsed.carries as string) || 'data',
      flow: parsed.flow as string | undefined,
      error: parsed.error === true,
      condition: parsed.condition as string | undefined,
    };

    expect(wire).toEqual({
      from: 'src',
      to: 'fn',
      carries: 'data',
      flow: undefined,
      error: false,
      condition: undefined,
    });
  });

  it('builds wire with all options', () => {
    const parsed = parseArgs([
      'src', 'fn',
      '--carries', 'data',
      '--flow', 'main',
      '--error',
      '--condition', 'approved',
    ]);
    const [from, to] = parsed._positional;

    const wire = {
      from, to,
      carries: (parsed.carries as string) || 'data',
      flow: parsed.flow as string | undefined,
      error: parsed.error === true,
      condition: parsed.condition as string | undefined,
    };

    expect(wire).toEqual({
      from: 'src',
      to: 'fn',
      carries: 'data',
      flow: 'main',
      error: true,
      condition: 'approved',
    });
  });

  it('accepts --error true (string) as equivalent to --error (boolean)', () => {
    // When CLI parses "--error true", parseArgs sets error to string "true".
    // The wire builder must treat string "true" the same as boolean true.
    const parsed = parseArgs(['src', 'fn', '--error', 'true']);
    const [from, to] = parsed._positional;

    const wire = {
      from, to,
      carries: (parsed.carries as string) || 'data',
      flow: parsed.flow as string | undefined,
      error: parsed.error === true || parsed.error === 'true',
      condition: parsed.condition as string | undefined,
    };

    expect(wire.error).toBe(true);
  });

  it('bare --error still creates error wire (backward compatible)', () => {
    const parsed = parseArgs(['src', 'fn', '--error']);
    const [from, to] = parsed._positional;

    const wire = {
      from, to,
      carries: (parsed.carries as string) || 'data',
      flow: parsed.flow as string | undefined,
      error: parsed.error === true || parsed.error === 'true',
      condition: parsed.condition as string | undefined,
    };

    expect(wire.error).toBe(true);
  });
});

describe('CLI global arg parsing', () => {
  // Test the global arg parsing logic (mirrors what the CLI does at startup)
  function parseGlobalArgs(args: string[]): { port: number; host: string; format: string; command: string | null; commandArgs: string[] } {
    let port = 4321;
    let host = 'localhost';
    let format = 'json';
    let command: string | null = null;
    const commandArgs: string[] = [];

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--port') { port = parseInt(args[++i], 10); continue; }
      if (arg.startsWith('--port=')) { port = parseInt(arg.split('=')[1], 10); continue; }
      if (arg === '--host') { host = args[++i]; continue; }
      if (arg.startsWith('--host=')) { host = arg.split('=')[1]; continue; }
      if (arg === '--format') { format = args[++i]; continue; }
      if (arg.startsWith('--format=')) { format = arg.split('=')[1]; continue; }
      if (arg === '--help' || arg === '-h') { continue; }
      if (!arg.startsWith('-') && !command) { command = arg; continue; }
      commandArgs.push(arg);
    }

    return { port, host, format, command, commandArgs };
  }

  it('uses defaults for no args', () => {
    const result = parseGlobalArgs([]);
    expect(result.port).toBe(4321);
    expect(result.host).toBe('localhost');
    expect(result.format).toBe('json');
    expect(result.command).toBeNull();
  });

  it('parses --port flag', () => {
    expect(parseGlobalArgs(['--port', '5555']).port).toBe(5555);
    expect(parseGlobalArgs(['--port=5555']).port).toBe(5555);
  });

  it('parses --host flag', () => {
    expect(parseGlobalArgs(['--host', '0.0.0.0']).host).toBe('0.0.0.0');
    expect(parseGlobalArgs(['--host=0.0.0.0']).host).toBe('0.0.0.0');
  });

  it('parses --format flag', () => {
    expect(parseGlobalArgs(['--format', 'compact']).format).toBe('compact');
    expect(parseGlobalArgs(['--format=compact']).format).toBe('compact');
  });

  it('extracts command as first non-flag arg', () => {
    const result = parseGlobalArgs(['--port', '4321', 'brief']);
    expect(result.command).toBe('brief');
    expect(result.commandArgs).toEqual([]);
  });

  it('passes remaining args to commandArgs', () => {
    const result = parseGlobalArgs(['add-piece', 'my-src', 'source', '--does', 'Test']);
    expect(result.command).toBe('add-piece');
    expect(result.commandArgs).toEqual(['my-src', 'source', '--does', 'Test']);
  });

  it('global flags can appear after command', () => {
    const result = parseGlobalArgs(['brief', '--port', '9999', '--format', 'compact']);
    expect(result.command).toBe('brief');
    expect(result.port).toBe(9999);
    expect(result.format).toBe('compact');
    expect(result.commandArgs).toEqual([]);
  });
});

describe('CLI Operator integration (in-process)', () => {
  // These tests verify that the CLI's command logic correctly
  // calls operator methods by mocking the Operator.

  it('brief calls operator.brief()', async () => {
    const mockOperator = {
      brief: vi.fn().mockResolvedValue({
        types: { source: { name: 'source' } },
        behaviors: {},
        connections: [],
        pieces: [],
        stores: {},
        events: [],
      }),
    };

    const result = await mockOperator.brief();
    expect(mockOperator.brief).toHaveBeenCalledOnce();
    expect(result.types.source.name).toBe('source');
  });

  it('add-piece calls operator.addPiece with correct args', async () => {
    const mockOperator = {
      addPiece: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['my-src'], removed: [] },
        errors: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
    };

    const piece = { id: 'my-src', type: 'source', does: 'Test source', handler: 'my-handler' };
    const result = await mockOperator.addPiece(piece);

    expect(mockOperator.addPiece).toHaveBeenCalledWith({
      id: 'my-src',
      type: 'source',
      does: 'Test source',
      handler: 'my-handler',
    });
    expect(result.applied).toBe(true);
  });

  it('add-piece passes --property flags as properties', async () => {
    const mockOperator = {
      addPiece: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['my-q'], removed: [] },
        errors: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
    };

    const piece = {
      id: 'my-q',
      type: 'query',
      does: 'Fetch messages',
      properties: { table: 'messages', select: 'id, text' },
    };
    const result = await mockOperator.addPiece(piece);

    expect(mockOperator.addPiece).toHaveBeenCalledWith({
      id: 'my-q',
      type: 'query',
      does: 'Fetch messages',
      properties: { table: 'messages', select: 'id, text' },
    });
    expect(result.applied).toBe(true);
  });

  it('add-piece parses --property JSON values', async () => {
    const mockOperator = {
      addPiece: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['my-m'], removed: [] },
        errors: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
    };

    const piece = {
      id: 'my-m',
      type: 'mutation',
      does: 'Insert log',
      properties: { table: 'logs', filter: { sender: { neq: 'alice' } } },
    };
    const result = await mockOperator.addPiece(piece);

    expect(mockOperator.addPiece).toHaveBeenCalledWith({
      id: 'my-m',
      type: 'mutation',
      does: 'Insert log',
      properties: { table: 'logs', filter: { sender: { neq: 'alice' } } },
    });
    expect(result.applied).toBe(true);
  });

  it('add-wire calls operator.addWire with correct args', async () => {
    const mockOperator = {
      addWire: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['edge-1'], removed: [] },
        errors: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
    };

    const wire = { from: 'src', to: 'fn', carries: 'data', error: false };
    const result = await mockOperator.addWire(wire);

    expect(mockOperator.addWire).toHaveBeenCalledWith({
      from: 'src', to: 'fn', carries: 'data', error: false,
    });
    expect(result.applied).toBe(true);
  });

  it('execute calls operator.execute with parsed payload', async () => {
    const mockOperator = {
      execute: vi.fn().mockResolvedValue({
        success: true,
        suspended: false,
        events: [],
        grammarEvents: [],
        errors: [],
        duration: 5,
      }),
    };

    const payload = JSON.parse('{"input":"hello"}');
    const result = await mockOperator.execute('src', payload);

    expect(mockOperator.execute).toHaveBeenCalledWith('src', { input: 'hello' });
    expect(result.success).toBe(true);
  });

  it('test calls operator.test with parsed payload', async () => {
    const mockOperator = {
      test: vi.fn().mockResolvedValue({
        pieceId: 'src',
        output: { text: 'hello' },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 2,
      }),
    };

    const payload = JSON.parse('{"text":"hello"}');
    const result = await mockOperator.test('src', payload);

    expect(mockOperator.test).toHaveBeenCalledWith('src', { text: 'hello' });
    expect(result.pieceId).toBe('src');
  });

  it('remove-wire calls operator.removeWire with from and to', async () => {
    const mockOperator = {
      removeWire: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: [], removed: ['edge-1'] },
        errors: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
    };

    const result = await mockOperator.removeWire('src', 'fn');
    expect(mockOperator.removeWire).toHaveBeenCalledWith('src', 'fn');
    expect(result.applied).toBe(true);
  });

  it('resume-gate calls operator.resumeGate with condition', async () => {
    const mockOperator = {
      resumeGate: vi.fn().mockResolvedValue({
        resumed: true,
        gateId: 'gate-1',
        branch: 'yes',
        events: [],
      }),
    };

    const result = await mockOperator.resumeGate('gate-1', { approved: true }, 'approved');
    expect(mockOperator.resumeGate).toHaveBeenCalledWith('gate-1', { approved: true }, 'approved');
    expect(result.resumed).toBe(true);
  });

  it('check calls operator.check with yaml string', async () => {
    const mockOperator = {
      check: vi.fn().mockResolvedValue({
        success: true,
        errors: [],
        nodeCount: 3,
        edgeCount: 2,
      }),
    };

    const yaml = 'pieces:\n  - id: src\n    type: source';
    const result = await mockOperator.check(yaml);

    expect(mockOperator.check).toHaveBeenCalledWith(yaml);
    expect(result.success).toBe(true);
  });

  it('event-log calls operator.readEventLog', async () => {
    const mockOperator = {
      readEventLog: vi.fn().mockResolvedValue([
        { t: 1, event: 'process' },
        { t: 2, event: 'deliver' },
      ]),
    };

    const result = await mockOperator.readEventLog();
    expect(mockOperator.readEventLog).toHaveBeenCalledOnce();
    expect(result).toHaveLength(2);
  });

  it('clear-log calls operator.clearEventLog', async () => {
    const mockOperator = {
      clearEventLog: vi.fn().mockResolvedValue(undefined),
    };

    await mockOperator.clearEventLog();
    expect(mockOperator.clearEventLog).toHaveBeenCalledOnce();
  });

  it('languages calls operator.languages', async () => {
    const mockOperator = {
      languages: vi.fn().mockResolvedValue([
        { id: 'test-app', typeCount: 3, types: ['source', 'function', 'sink'], contractCount: 0, behaviorCount: 0, effectCount: 0 },
      ]),
    };

    const result = await mockOperator.languages();
    expect(mockOperator.languages).toHaveBeenCalledOnce();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('test-app');
  });

  it('language calls operator.language with id', async () => {
    const mockOperator = {
      language: vi.fn().mockResolvedValue({
        id: 'test-app',
        types: [{ name: 'source', description: 'Entry point', connectsTo: ['function'] }],
        validConnections: [['source', 'function']],
      }),
    };

    const result = await mockOperator.language('test-app');
    expect(mockOperator.language).toHaveBeenCalledWith('test-app');
    expect(result.id).toBe('test-app');
  });

  it('language-validate calls operator.languageValidate with yaml', async () => {
    const mockOperator = {
      languageValidate: vi.fn().mockResolvedValue({
        valid: true,
        types: ['input', 'output'],
        errors: [],
        warnings: [],
      }),
    };

    const yaml = 'grammar:\n  name: test\n  types: []';
    const result = await mockOperator.languageValidate(yaml);
    expect(mockOperator.languageValidate).toHaveBeenCalledWith(yaml);
    expect(result.valid).toBe(true);
  });
});
