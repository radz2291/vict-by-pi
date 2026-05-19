import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { boot } from '@vict/runtime';
import { createPiServiceEntry } from './src/boot-factory.js';
import { serve } from '@vict/gateway';
import type { PiServiceInterface, PiPromptResult } from './src/types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function createMockPiService(): any {
  return {
    prompt: async (text: string): Promise<PiPromptResult> => ({
      text: `Mock response to: "${text}"`,
      messages: [
        { role: 'user', content: text },
        { role: 'assistant', content: `Mock response to: "${text}"` },
      ],
    }),
    steer: async () => {}, followUp: async () => {}, abort: async () => {},
    setModel: async () => {}, setThinkingLevel: () => {},
    cycleModel: async () => undefined, cycleThinkingLevel: () => undefined,
    getModel: () => ({ id: 'mock-model' }), getThinkingLevel: () => 'medium',
    getAvailableModels: async () => [], findModel: () => undefined,
    compact: async () => ({}), abortCompaction: () => {},
    getSessionId: () => 'pi-session', getSessionFile: () => undefined,
    isStreaming: () => false, getMessages: () => [], getAgent: () => ({}),
    replaceMessages: () => {}, replaceTools: () => {}, waitForIdle: async () => {},
    navigateTree: async () => ({}),
    getEntries: () => [], getTree: () => [], getPath: () => [],
    getLeafEntry: () => undefined, getEntry: () => undefined, getChildren: () => [],
    getLabel: () => undefined, setLabel: () => {},
    branch: () => {}, branchWithSummary: () => {}, createBranchedSession: () => '',
    newSession: async () => {}, switchSession: async () => {},
    fork: async () => {}, importFromJsonl: async () => {},
    listSessions: async () => [], listAllSessions: async () => [],
    flushSettings: async () => {}, drainSettingsErrors: () => [],
    dispose: () => {}, boot: async () => {},
    setEventForwarder: () => {}, subscribe: () => () => {},
  };
}

const blueprintYaml = readFileSync(resolve(__dirname, 'pi-chat.yaml'), 'utf-8');
const entry = createPiServiceEntry({
  blueprintYaml,
  piServiceOverrides: createMockPiService(),
});
const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
app.setFlow('Chat');

const gateway = await serve(app, { port: 4321 });
console.log(`Pi-service gateway listening on ${gateway.url}`);
console.log(`Routes: GET /describe | GET /inspect | GET /event-log | DELETE /event-log | POST /execute | POST /check`);
