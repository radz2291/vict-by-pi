#!/usr/bin/env node
// ============================================================
// VICT CLI — Thin shell over the Operator for bash interaction
// ============================================================
//
// One command per operator method. No logic, no validation,
// no transformation. Argument parsing → operator call → print.
//
// Usage:
//   npx tsx agent/src/cli.ts brief --port=4321
//   npx tsx agent/src/cli.ts add-piece my-src source --does "Entry" --port=4321
//   npx tsx agent/src/cli.ts add-piece my-q query --does "Fetch" --property table=messages --port=4321
//   echo '{"q":"hi"}' | npx tsx agent/src/cli.ts execute my-src --port=4321

import { Operator } from './operator.js';
import { Healer } from './healer.js';
import { scaffold, discoverLanguages } from './scaffold.js';
import type { GraphPlan, Diagnosis } from './types.js';
import { resolve } from 'node:path';

// ── Global state (populated during arg parsing) ───────────

let port = 4321;
let host = 'localhost';
let format = 'json';

// ── Parse global args and extract command ──────────────────

const rawArgs = process.argv.slice(2);
let command: string | null = null;
const commandArgs: string[] = [];

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === '--port') { port = parseInt(rawArgs[++i], 10); continue; }
  if (arg.startsWith('--port=')) { port = parseInt(arg.split('=')[1], 10); continue; }
  if (arg === '--host') { host = rawArgs[++i]; continue; }
  if (arg.startsWith('--host=')) { host = arg.split('=')[1]; continue; }
  if (arg === '--format') { format = rawArgs[++i]; continue; }
  if (arg.startsWith('--format=')) { format = arg.split('=')[1]; continue; }
  if (arg === '--help' || arg === '-h') { printHelp(); process.exit(0); }
  if (!arg.startsWith('-') && !command) { command = arg; continue; }
  commandArgs.push(arg);
}

if (!command) { printHelp(); process.exit(1); }

// ── Create operator and run ────────────────────────────────

const baseUrl = `http://${host}:${port}`;
const op = new Operator(baseUrl);

runCommand(command, commandArgs).catch(err => {
  console.error(JSON.stringify({ error: err.message }));
  process.exit(1);
});

// ── Command router ─────────────────────────────────────────

async function runCommand(cmd: string, args: string[]): Promise<void> {
  switch (cmd) {
    case 'brief':       return cmdBrief(args);
    case 'state':       return cmdState(args);
    case 'pieces':      return cmdPieces(args);
    case 'stores':      return cmdStores(args);
    case 'graph':       return cmdGraph(args);
    case 'trace':       return cmdTrace(args);
    case 'add-piece':   return cmdAddPiece(args);
    case 'add-wire':    return cmdAddWire(args);
    case 'remove-piece': return cmdRemovePiece(args);
    case 'remove-wire': return cmdRemoveWire(args);
    case 'test':        return cmdTest(args);
    case 'execute':     return cmdExecute(args);
    case 'check':       return cmdCheck(args);
    case 'resume-gate': return cmdResumeGate(args);
    case 'event-log':   return cmdEventLog(args);
    case 'clear-log':   return cmdClearLog(args);
    case 'reset':        return cmdReset(args);
    case 'playbooks':   return cmdPlaybooks(args);
    case 'playbook':    return cmdPlaybook(args);
    case 'build-plan':  return cmdBuildPlan(args);
    case 'diagnose':    return cmdDiagnose(args);
    case 'heal':        return cmdHeal(args);
    case 'init':        return cmdInit(args);
    case 'languages':   return cmdLanguages(args);
    case 'language':    return cmdLanguage(args);
    case 'language-validate': return cmdLanguageValidate(args);
    default:
      console.error(JSON.stringify({ error: `Unknown command: ${cmd}` }));
      process.exit(1);
  }
}

// ── Arg parsing helper ─────────────────────────────────────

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
        appendMulti(result, key, val);
      } else {
        const key = arg.slice(2);
        if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
          appendMulti(result, key, args[++i]);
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

/** Append a value to a key, supporting repeatable flags as arrays */
function appendMulti(result: ParsedArgs, key: string, val: string | boolean): void {
  const existing = result[key];
  if (existing === undefined) {
    result[key] = val;
  } else if (Array.isArray(existing)) {
    existing.push(val);
  } else {
    result[key] = [existing, val];
  }
}

// ── Payload reading (flag or stdin) ────────────────────────

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    // Set a short deadline so we don't hang if stdin is a pipe with no data
    const timeout = setTimeout(() => {
      process.stdin.destroy();
      resolve('');
    }, 100);

    process.stdin.on('data', (c: Buffer) => chunks.push(c));
    process.stdin.on('end', () => {
      clearTimeout(timeout);
      resolve(Buffer.concat(chunks).toString().trim());
    });
    process.stdin.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    // If stdin is a TTY, resume it so 'end' fires
    if (process.stdin.isTTY) {
      clearTimeout(timeout);
      resolve('');
    } else {
      process.stdin.resume();
    }
  });
}

async function readPayload(parsed: ParsedArgs): Promise<any> {
  if (parsed.payload) {
    try {
      return JSON.parse(parsed.payload as string);
    } catch {
      console.error(JSON.stringify({ error: 'Invalid JSON in --payload' }));
      process.exit(1);
    }
  }
  // Only try stdin if it looks like there's data piped in
  if (!process.stdin.isTTY) {
    const input = await readStdin();
    if (input) {
      try {
        return JSON.parse(input);
      } catch {
        console.error(JSON.stringify({ error: 'Invalid JSON from stdin' }));
        process.exit(1);
      }
    }
  }
  return {};
}

/** Read raw string from --yaml flag or stdin */
async function readYamlOrStdin(parsed: ParsedArgs): Promise<string | null> {
  if (parsed.yaml) return parsed.yaml as string;
  if (!process.stdin.isTTY) {
    const input = await readStdin();
    if (input) return input;
  }
  return null;
}

// ── Output formatting ──────────────────────────────────────

function print(result: any): void {
  if (format === 'compact') {
    if (typeof result !== 'object' || result === null) {
      console.log(result);
      return;
    }
    for (const [key, value] of Object.entries(result)) {
      console.log(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`);
    }
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
}

// ── Command implementations ────────────────────────────────

async function cmdBrief(_args: string[]): Promise<void> {
  if (format === 'compact') {
    const result = await op.brief();
    const types = Object.keys(result.types);
    const behaviors = Object.keys(result.behaviors);

    // Check if any type has language attribution (multi-language)
    const hasLangAttr = types.some(t => (result.types[t] as any).language);

    console.log(`Types: ${types.length}`);
    if (hasLangAttr) {
      for (const t of types) {
        const lang = (result.types[t] as any).language;
        console.log(`  ${t} (${lang})`);
      }
    } else {
      console.log(`  ${types.join(', ')}`);
    }

    console.log(`Behaviors: ${behaviors.join(', ')}`);
    console.log(`Connection rules: ${result.connections.length}`);
    console.log(`Guide rules: ${result.guide?.rules?.length ?? 0}`);
    console.log(`Guide procedures: ${Object.keys(result.guide?.procedures ?? {}).join(', ')}`);
    return;
  }
  print(await op.brief());
}

async function cmdState(_args: string[]): Promise<void> {
  const state = await op.readState();
  if (format === 'compact') {
    console.log(`Pieces: ${state.pieces.length}`);
    for (const p of state.pieces) {
      console.log(`  ${p.id} (${p.type})`);
    }
    console.log(`Stores: ${Object.keys(state.dataStores).length}`);
    for (const [name, data] of Object.entries(state.dataStores)) {
      console.log(`  ${name}: ${(data as any[]).length} entries`);
    }
    console.log(`Events: ${state.eventLog.length}`);
    console.log(`Errors: ${state.errors.length}`);
    return;
  }
  print(state);
}

async function cmdPieces(_args: string[]): Promise<void> {
  const state = await op.readState();
  print(state.pieces);
}

async function cmdStores(_args: string[]): Promise<void> {
  const state = await op.readState();
  print(state.dataStores);
}

async function cmdGraph(_args: string[]): Promise<void> {
  const yaml = await op.readGraph();
  console.log(yaml);
}

async function cmdTrace(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict trace <id>' }));
    process.exit(1);
  }
  print(await op.trace(id));
}

async function cmdAddPiece(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id, type] = parsed._positional;

  if (!id || !type) {
    console.error(JSON.stringify({ error: 'Usage: vict add-piece <id> <type> [--does <desc>] [--handler <name>] [--behavior <json>] [--input <contract>] [--output <contract>] [--property key=value] [--properties <json>]' }));
    process.exit(1);
  }

  const piece: any = { id, type, does: (parsed.does as string) || '' };
  if (parsed.handler) piece.handler = parsed.handler;
  if (parsed.input) piece.input = parsed.input;
  if (parsed.output) piece.output = parsed.output;
  if (parsed.behavior) {
    try {
      const behavior = JSON.parse(parsed.behavior as string);
      // Normalize: always extract type and put everything else under fields.
      // This handles both flat {type, url, method} and nested {type, fields: {url, method}}.
      // For behaviors where a field is literally named "fields" (like pick), the
      // flat format {type:"pick", fields:["a","b"]} becomes {type:"pick", fields:{fields:["a","b"]}}.
      if (behavior.type && typeof behavior.type === 'string') {
        const { type, ...rest } = behavior;
        piece.behavior = { type, fields: rest };
      } else {
        // Already in {type, fields} format or unrecognized — pass through
        piece.behavior = behavior;
      }
    } catch {
      console.error(JSON.stringify({ error: 'Invalid JSON in --behavior' }));
      process.exit(1);
    }
  }
  if (parsed.kind) piece.kind = parsed.kind;
  if (parsed.field) piece.field = parsed.field;
  if (parsed.over) piece.over = parsed.over;
  if (parsed.as) piece.as = parsed.as;

  // --property key=value (repeatable) and --properties json
  const properties: Record<string, any> = {};
  if (parsed.properties) {
    try {
      Object.assign(properties, JSON.parse(parsed.properties as string));
    } catch {
      console.error(JSON.stringify({ error: 'Invalid JSON in --properties' }));
      process.exit(1);
    }
  }
  const propArgs = Array.isArray(parsed.property) ? parsed.property : parsed.property ? [parsed.property] : [];
  for (const prop of propArgs) {
    const eqIdx = (prop as string).indexOf('=');
    if (eqIdx === -1) {
      console.error(JSON.stringify({ error: `Invalid --property format: "${prop}". Use --property key=value` }));
      process.exit(1);
    }
    const key = (prop as string).slice(0, eqIdx);
    let val: any = (prop as string).slice(eqIdx + 1);
    // Try parsing as JSON for objects/arrays/numbers/booleans
    try {
      const parsed2 = JSON.parse(val);
      if (typeof parsed2 !== 'string') val = parsed2;
    } catch { /* keep as string */ }
    properties[key] = val;
  }
  if (Object.keys(properties).length > 0) {
    piece.properties = properties;
  }

  print(await op.addPiece(piece));
}

async function cmdAddWire(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [from, to] = parsed._positional;

  if (!from || !to) {
    console.error(JSON.stringify({ error: 'Usage: vict add-wire <from> <to> [--carries <name>] [--flow <name>] [--error] [--condition <value>] [--on <value>]' }));
    process.exit(1);
  }

  print(await op.addWire({
    from,
    to,
    carries: (parsed.carries as string) || 'data',
    flow: parsed.flow as string | undefined,
    error: parsed.error === true || parsed.error === 'true',
    condition: (parsed.on as string) ?? (parsed.condition as string) | undefined,
  }));
}

async function cmdRemovePiece(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict remove-piece <id> [--cascade]' }));
    process.exit(1);
  }

  if (parsed.cascade) {
    // Find all connected wires via trace, remove them, then remove the piece
    const traceResult = await op.trace(id);
    if (traceResult.error) {
      print({ applied: false, changes: { added: [], removed: [] }, errors: [{ message: traceResult.error }], warnings: [], state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true } });
      return;
    }

    // Collect all edges connected to this piece
    const edgesToRemove: Array<{ from: string; to: string }> = [];
    for (const edge of traceResult.edges) {
      if (edge.from === id || edge.to === id) {
        edgesToRemove.push({ from: edge.from, to: edge.to });
      }
    }

    // Remove all wires, then remove the piece
    for (const { from, to } of edgesToRemove) {
      await op.removeWire(from, to);
    }
    const pieceResult = await op.removePiece(id);
    print({
      ...pieceResult,
      cascade: { wiresRemoved: edgesToRemove.length },
    });
  } else {
    print(await op.removePiece(id));
  }
}

async function cmdRemoveWire(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [from, to] = parsed._positional;
  if (!from || !to) {
    console.error(JSON.stringify({ error: 'Usage: vict remove-wire <from> <to>' }));
    process.exit(1);
  }
  print(await op.removeWire(from, to));
}

async function cmdTest(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict test <id> [--payload <json>]' }));
    process.exit(1);
  }
  const payload = await readPayload(parsed);
  print(await op.test(id, payload));
}

async function cmdExecute(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict execute <id> [--payload <json>]' }));
    process.exit(1);
  }
  const payload = await readPayload(parsed);
  print(await op.execute(id, payload));
}

async function cmdCheck(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const yaml = await readYamlOrStdin(parsed);
  if (!yaml) {
    console.error(JSON.stringify({ error: 'Usage: vict check --yaml <yaml-content> (inline YAML, not file path. Use: --yaml "$(cat file.yaml)")' }));
    process.exit(1);
  }
  print(await op.check(yaml));
}

async function cmdResumeGate(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict resume-gate <id> [--payload <json>] [--condition <value>]' }));
    process.exit(1);
  }
  const payload = await readPayload(parsed);
  print(await op.resumeGate(id, payload, parsed.condition as string | undefined));
}

async function cmdEventLog(_args: string[]): Promise<void> {
  print(await op.readEventLog());
}

async function cmdClearLog(_args: string[]): Promise<void> {
  await op.clearEventLog();
  print({ cleared: true });
}

async function cmdReset(_args: string[]): Promise<void> {
  const result = await op.resetGraph();
  print(result);
}

async function cmdPlaybooks(_args: string[]): Promise<void> {
  const result = await op.playbooks();

  const patterns = Array.isArray(result) ? result : (result as any).patterns ?? [];

  if (format === 'compact') {
    if (!patterns || patterns.length === 0) {
      console.log('No playbooks available.');
      return;
    }
    const maxName = Math.max(...patterns.map((e: any) => e.name.length), 4);
    const maxTags = Math.max(...patterns.map((e: any) => (e.tags ?? []).join(', ').length), 4);
    // Use terminal width (default 80) minus name and tag columns minus spacing
    const termWidth = process.stdout.columns && process.stdout.columns > 60 ? process.stdout.columns : 100;
    const whenWidth = Math.max(40, termWidth - maxName - maxTags - 6); // 6 for spacing
    console.log(`${'NAME'.padEnd(maxName)}  ${'TAGS'.padEnd(maxTags)}  WHEN`);
    console.log(`${'─'.repeat(maxName)}  ${'─'.repeat(maxTags)}  ${'─'.repeat(whenWidth)}`);
    for (const entry of patterns as any[]) {
      const name = entry.name.padEnd(maxName);
      const tags = (entry.tags ?? []).join(', ').padEnd(maxTags);
      const when = (entry.when ?? '').split('\n').find((l: string) => l.trim()) ?? '';
      const whenShort = when.length > whenWidth ? when.slice(0, whenWidth - 3) + '...' : when;
      console.log(`${name}  ${tags} ${whenShort}`);
    }
    console.log(`\n${patterns.length} playbooks. Use "vict playbook <name>" for details.`);
    return;
  }
  print(result);
}

async function cmdPlaybook(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [name] = parsed._positional;
  if (!name) {
    console.error(JSON.stringify({ error: 'Usage: vict playbook <name> [--variant <name>]' }));
    process.exit(1);
  }
  try {
    if (parsed.variant) {
      print(await op.playbookWithVariant(name, parsed.variant as string));
    } else {
      print(await op.playbook(name));
    }
  } catch (err: any) {
    console.error(JSON.stringify({ error: err.message ?? String(err) }));
    process.exit(1);
  }
}

async function cmdBuildPlan(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  let planJson = parsed.plan as string;

  if (!planJson) {
    // Try stdin
    planJson = await readStdin();
  }

  if (!planJson) {
    console.error(JSON.stringify({ error: 'Usage: vict build-plan --plan <json>' }));
    process.exit(1);
  }

  let plan: GraphPlan;
  try {
    plan = JSON.parse(planJson);
  } catch {
    console.error(JSON.stringify({ error: 'Invalid JSON in --plan' }));
    process.exit(1);
  }

  print(await op.buildPlan(plan));
}

async function cmdDiagnose(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict diagnose <piece-id>' }));
    process.exit(1);
  }
  const healer = new Healer(op);
  print(await healer.diagnose(id));
}

async function cmdHeal(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  let diagnosisJson = parsed.diagnosis as string;

  if (!diagnosisJson) {
    diagnosisJson = await readStdin();
  }

  if (!diagnosisJson) {
    console.error(JSON.stringify({ error: 'Usage: vict heal --diagnosis <json>' }));
    process.exit(1);
  }

  let diagnosis: Diagnosis;
  try {
    diagnosis = JSON.parse(diagnosisJson);
  } catch {
    console.error(JSON.stringify({ error: 'Invalid JSON in --diagnosis' }));
    process.exit(1);
  }

  const healer = new Healer(op);
  print(await healer.heal(diagnosis));
}

// ── Init command (scaffold) ───────────────────────────────

async function cmdInit(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [name] = parsed._positional;

  if (!name) {
    console.error(JSON.stringify({ error: 'Usage: vict init <name> --languages <list> [--adapter <list>]' }));
    process.exit(1);
  }

  const languagesStr = parsed.languages as string;
  if (!languagesStr) {
    console.error(JSON.stringify({ error: 'Usage: vict init <name> --languages <list> (e.g., --languages app or --languages app,supabase)' }));
    process.exit(1);
  }

  const languageNames = languagesStr.split(',').map(s => s.trim()).filter(Boolean);

  // Parse --adapter flag (comma-separated)
  const adapterStr = parsed.adapter as string;
  const adapterNames = adapterStr ? adapterStr.split(',').map(s => s.trim()).filter(Boolean) : [];

  // Discover vict root by looking for lang-* directories
  // Default: current working directory (user should be in the Vict repo)
  let victRoot = process.cwd();
  if (parsed.root) {
    victRoot = resolve(parsed.root as string);
  }

  const result = scaffold(name, languageNames, victRoot, undefined, { adapters: adapterNames });

  if (format === 'compact') {
    if (result.success) {
      console.log(`Created ${result.directory}`);
      for (const f of result.files) {
        console.log(`  ${f}`);
      }
      if (result.nextSteps.length > 0) {
        console.log('');
        console.log('Next steps:');
        for (const step of result.nextSteps) {
          console.log(`  ${step}`);
        }
      }
    } else {
      for (const err of result.errors) {
        console.error(`Error: ${err}`);
      }
      process.exit(1);
    }
  } else {
    print(result);
  }
}

// ── Language commands ──────────────────────────────────────

async function cmdLanguages(_args: string[]): Promise<void> {
  const languages = await op.languages();

  if (format === 'compact') {
    if (languages.length === 0) {
      console.log('No languages loaded.');
      return;
    }
    for (const lang of languages) {
      const maxTypeLen = 50;
      const typeStr = lang.types.join(', ');
      const display = typeStr.length > maxTypeLen ? typeStr.slice(0, maxTypeLen - 3) + '...' : typeStr;
      console.log(`${lang.id}    ${lang.typeCount} types: ${display}`);
    }
    return;
  }
  print(languages);
}

async function cmdLanguage(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict language <id>' }));
    process.exit(1);
  }
  try {
    print(await op.language(id));
  } catch (err: any) {
    console.error(JSON.stringify({ error: err.message ?? String(err) }));
    process.exit(1);
  }
}

async function cmdLanguageValidate(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const yaml = await readYamlOrStdin(parsed);
  if (!yaml) {
    console.error(JSON.stringify({ error: 'Usage: vict language-validate --yaml <yaml-content> (inline YAML, not file path. Use: --yaml "$(cat file.yaml)")' }));
    process.exit(1);
  }
  print(await op.languageValidate(yaml));
}

// ── Help text ──────────────────────────────────────────────

function printHelp(): void {
  console.log(`Usage: vict <command> [options]

Commands:
  init <name> --languages <list> [--adapter <list>]  Scaffold a new app project
  brief                          Learn the app (types, behaviors, connections, guide)
  state                          Full app state (pieces, stores, events)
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
  reset                          Reset the graph to empty (remove all pieces and wires)
  playbooks                      Browse the playbook catalog
  playbook <name> [--variant <name>]  Read a full playbook entry (merged with variant if given)
  build-plan --plan <json>       Build a graph from a plan
  diagnose <id>                  Diagnose a broken piece
  heal --diagnosis <json>        Apply a diagnosis and fix
  languages                      List loaded languages
  language <id>                  Full detail of one language
  language-validate [--yaml <yaml-content>]  Validate a proposed grammar.yaml (inline YAML content, not a file path. Use: --yaml "$(cat file.yaml)")

Init options:
  --languages <list>             Comma-separated language names (app, ai, space, supabase)
  --adapter <list>               Comma-separated adapter names (e.g., kit-svelte)
  --root <path>                  Path to Vict monorepo root (default: parent of cwd)

Global options:
  --port <number>                Server port (default: 4321)
  --host <string>                Server host (default: localhost)
  --format <json|compact>        Output format (default: json)
  --help                         Show this help

Add-piece options:
  --does <desc>                  Description
  --handler <name>               Handler name
  --behavior <json>              Behavior config as JSON object
  --input <contract>             Input contract name
  --output <contract>            Output contract name
  --kind <value>                 Source kind (tap, etc.)
  --field <value>                Source field
  --over <value>                 Fan over field
  --as <value>                   Fan as field

Add-wire options:
  --carries <name>               Wire carries name (default: data)
  --flow <name>                  Flow scope
  --error                        Mark as error wire
  --condition <value>            Conditional routing value (maps to edge 'on' property)
  --on <value>                   Alias for --condition

Remove-piece options:
  --cascade                      Auto-remove all connected wires before removing the piece

Build-plan options:
  --plan <json>                  JSON GraphPlan to build
  stdin                          Read JSON plan from stdin if not a TTY

Diagnose options:
  <piece-id>                     The piece to diagnose

Heal options:
  --diagnosis <json>             JSON Diagnosis to apply
  stdin                          Read JSON diagnosis from stdin if not a TTY

Payload:
  --payload <json>               JSON payload for test/execute/resume-gate
  stdin                          Read JSON payload from stdin if not a TTY

Examples:
  vict init my-app --languages app
  vict init my-chat --languages app,ai
  vict init my-fullstack --languages app,supabase
  vict init my-app --languages app,supabase,space --adapter kit-svelte
  vict brief
  vict brief --format compact
  vict playbooks
  vict playbook search-with-external-api
  vict playbook search-with-external-api --variant search-with-local-store
  vict build-plan --plan '{"task":"...","sourcePlaybook":"...","pieces":[],"wires":[],"choices":{},"questions":[],"assumptions":[]}'
  vict pieces
  vict stores
  vict add-piece search-input source --does "Search input" --kind tap --field query
  vict add-piece my-query query --does "Fetch messages" --property table=messages --property select="id, text"
  vict add-piece my-mutation mutation --does "Insert row" --properties '{"table":"logs","op":"insert"}'
  vict add-wire search-input run-search --carries data
  vict test search-input --payload '{"query":"hello"}'
  vict execute search-input --payload '{"query":"hello"}'
  vict trace run-search
  vict remove-piece old-fn --cascade
  vict resume-gate wait-for-manager --condition approved --payload '{"approved":true}'
  vict diagnose broken-piece
  vict heal --diagnosis '{"pieceId":"broken-piece","symptoms":[],"rootCause":"...","fix":{...}}'
  echo '{"query":"test"}' | vict execute search-input
`);
}
