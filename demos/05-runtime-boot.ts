// ============================================================
// Demo 05 — Pi-service booted through grammar-agnostic runtime
// ============================================================
//
// Proves: runtime.boot() works for a non-app-flow grammar.
// Same boot() function, different grammar, same AppInstance.
//
// Run: npx tsx demos/05-runtime-boot.ts

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { boot } from '@vict/runtime';
import { createPiServiceEntry } from '../src/boot-factory.js';
import type { PiServiceInterface, PiPromptResult } from '../src/types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Mock Pi Service ─────────────────────────────────────────

function createMockPiService(): any {
  return {
    prompt: async (text: string): Promise<PiPromptResult> => ({
      text: `🤖 Mock response to: "${text}"`,
      messages: [
        { role: 'user', content: text },
        { role: 'assistant', content: `🤖 Mock response to: "${text}"` },
      ],
    }),
    steer: async () => {},
    followUp: async () => {},
    abort: async () => {},
    setModel: async () => {},
    setThinkingLevel: () => {},
    cycleModel: async () => undefined,
    cycleThinkingLevel: () => undefined,
    getModel: () => ({ id: 'mock-model' }),
    getThinkingLevel: () => 'medium',
    getAvailableModels: async () => [],
    findModel: () => undefined,
    compact: async () => ({ success: true }),
    abortCompaction: () => {},
    getSessionId: () => 'demo-session',
    getSessionFile: () => undefined,
    isStreaming: () => false,
    getMessages: () => [],
    getAgent: () => ({}),
    replaceMessages: () => {},
    replaceTools: () => {},
    waitForIdle: async () => {},
    navigateTree: async () => ({ cancelled: false }),
    getEntries: () => [],
    getTree: () => [],
    getPath: () => [],
    getLeafEntry: () => undefined,
    getEntry: () => undefined,
    getChildren: () => [],
    getLabel: () => undefined,
    setLabel: () => {},
    branch: () => {},
    branchWithSummary: () => {},
    createBranchedSession: () => '',
    newSession: async () => {},
    switchSession: async () => {},
    fork: async () => async () => {},
    importFromJsonl: async () => {},
    listSessions: async () => [],
    listAllSessions: async () => [],
    flushSettings: async () => {},
    drainSettingsErrors: () => [],
    dispose: () => {},
    boot: async () => {},
    setEventForwarder: () => {},
    subscribe: () => () => {},
  };
}

// ── Main ────────────────────────────────────────────────────

async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('  Pi Service → Grammar-Agnostic Runtime');
  console.log('═══════════════════════════════════════════\n');

  // 1. Read pi-chat.yaml
  const blueprintYaml = readFileSync(resolve(__dirname, '..', 'pi-chat.yaml'), 'utf-8');
  console.log('1. Read pi-chat.yaml');

  // 2. Create entry via factory
  const entry = createPiServiceEntry({
    blueprintYaml,
    piServiceOverrides: createMockPiService(),
  });
  console.log('2. Created PiServiceGrammar via factory');

  // 3. Boot through grammar-agnostic runtime
  const app = await boot({
    grammar: entry.grammar,
    parsedBlueprint: entry.parsedBlueprint,
  });
  console.log('3. Booted through runtime.boot() — grammar-agnostic!');

  // 4. Set flow
  app.setFlow('Chat');

  // 5. Subscribe to events
  const events: any[] = [];
  app.onEvent(e => {
    if (e.type === 'node-processed') {
      console.log(`   ⚙️  Processed: ${e.nodeId}`);
    }
  });
  app.onGrammarEvent(e => events.push(e));

  // 6. Inject a message
  console.log('\n4. Injecting user message: "What is Vict?"\n');
  await app.inject('user-msg', { text: 'What is Vict?' });

  // 7. Check results
  const stored = app.read('history');
  console.log(`\n5. Stored messages: ${stored.length}`);
  for (const msg of stored) {
    console.log(`   [${msg.role}] ${msg.text}`);
  }

  // 8. Inspect
  const inspection = app.inspect();
  console.log(`\n6. Inspection:`);
  console.log(`   Grammar: ${inspection.grammar.id}`);
  console.log(`   Types: ${inspection.grammar.types.join(', ')}`);
  console.log(`   Pieces: ${inspection.pieces.map(p => p.id).join(', ')}`);
  console.log(`   Flows: ${inspection.flows.map(f => f.name).join(', ')}`);
  console.log(`   Events: ${inspection.eventLog.length} engine events`);

  console.log('\n═══════════════════════════════════════════');
  console.log('  ✅ Pi-service booted through agnostic runtime');
  console.log('═══════════════════════════════════════════');
}

main().catch(console.error);
