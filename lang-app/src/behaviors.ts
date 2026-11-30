// ============================================================
// BEHAVIORS — Seven built-in transforms for function pieces
// ============================================================
//
// Each behavior is a plain async function. No DSL. No special
// syntax. They receive a behavior config, the payload, and a
// context. They return a result.
//
// The function processor looks up behavior.type in BEHAVIOR_HANDLERS.
// Same pattern as looking up a handler by name. One code path.

import type { StateManager } from './types.js';

// ── Types ───────────────────────────────────────────────────

export interface BehaviorConfig {
  type: string;
  fields: Record<string, any>;
}

export interface BehaviorContext {
  stateManager: StateManager;
  config: Record<string, string>;
  /** Emit a grammar event (e.g., data-written after store mutation) */
  emitEvent?: (event: { type: string; pieceId: string; payload?: any }) => void;
}

export type BehaviorHandler = (
  config: BehaviorConfig,
  payload: any,
  ctx: BehaviorContext
) => Promise<any>;

// ── Expression Resolution ───────────────────────────────────

/**
 * Resolve an expression value against a payload.
 *
 * Resolution rules:
 *   - bare word → field from payload (e.g. `customer` → payload.customer)
 *   - 'quoted text' → literal string
 *   - expr + expr → string concatenation
 *   - {{field}} → payload field (for template strings)
 */
export function resolveExpression(
  expression: any,
  payload: any,
  config?: Record<string, string>
): any {
  // Non-string values pass through as-is (numbers, booleans, objects)
  if (typeof expression !== 'string') return expression;

  // Handle concatenation with +
  if (expression.includes('+')) {
    return resolveConcatenation(expression, payload, config);
  }

  // Handle template syntax {{field}} or {{nested.field}}
  const templateMatch = expression.match(/\{\{([\w.]+)\}\}/);
  if (templateMatch) {
    return resolveTemplate(expression, payload, config);
  }

  // Single-quoted literal: 'text'
  const literalMatch = expression.match(/^'(.*)'$/);
  if (literalMatch) {
    return literalMatch[1];
  }

  // Bare word → field reference
  if (/^\w+$/.test(expression)) {
    return payload[expression];
  }

  // Anything else → return as literal
  return expression;
}

/**
 * Resolve a concatenation expression: 'prefix ' + field + ' suffix'
 */
function resolveConcatenation(expression: string, payload: any, config?: Record<string, string>): string {
  // Split on + while preserving the parts
  const parts = splitOnPlus(expression);
  return parts
    .map(part => {
      const trimmed = part.trim();
      if (!trimmed) return '';

      // Literal
      const literalMatch = trimmed.match(/^'(.*)'$/);
      if (literalMatch) return literalMatch[1];

      // Template
      if (trimmed.includes('{{')) {
        return resolveTemplate(trimmed, payload, config);
      }

      // Bare word → field reference
      if (/^\w+$/.test(trimmed)) {
        const val = payload[trimmed];
        return val !== undefined ? String(val) : '';
      }

      return trimmed;
    })
    .join('');
}

/**
 * Split a string on + signs, respecting quoted sections.
 */
function splitOnPlus(expression: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuote = false;

  for (let i = 0; i < expression.length; i++) {
    const ch = expression[i];

    if (ch === "'" && !inQuote) {
      inQuote = true;
      current += ch;
    } else if (ch === "'" && inQuote) {
      inQuote = false;
      current += ch;
    } else if (ch === '+' && !inQuote) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }

  if (current) parts.push(current);
  return parts;
}

/**
 * Resolve {{field}} template references in a string.
 */
function resolveTemplate(template: string, payload: any, config?: Record<string, string>): string {
  return template.replace(/\{\{([\w.]+)\}\}/g, (_, key) => {
    // Config references: {{config.X}} → look up from config
    if (key.startsWith('config.') && config) {
      const configKey = key.slice('config.'.length);
      const val = config[configKey];
      return val !== undefined ? String(val) : '';
    }
    const val = getNestedValue(payload, key);
    return val !== undefined ? String(val) : '';
  });
}

// ── Config Reference Resolution ─────────────────────────────

/**
 * Get a nested value from an object using dot notation.
 * getNestedValue({a: {b: 1}}, 'a.b') → 1
 */
function getNestedValue(obj: any, path: string): any {
  if (obj === null || obj === undefined) return undefined;
  const parts = path.split('.');
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

// ── Config Reference Resolution ─────────────────────────────

/**
 * Resolve {{config.X}} references in a string from runtime config.
 */
export function resolveConfigReferences(
  value: string,
  config: Record<string, string>
): string {
  return value.replace(/\{\{config\.(\w+)\}\}/g, (_, key) => {
    const resolved = config[key];
    if (resolved === undefined) {
      throw new Error(`Config reference {{config.${key}}} not found in environment`);
    }
    return resolved;
  });
}

// ── Behavior Implementations ────────────────────────────────

/**
 * 1. map — Transform fields from input to output.
 *
 * Each key in `fields` maps to an expression resolved against the payload.
 */
async function executeMap(
  config: BehaviorConfig,
  payload: any,
  _ctx: BehaviorContext
): Promise<any> {
  const result: Record<string, any> = {};
  for (const [key, expression] of Object.entries(config.fields)) {
    result[key] = resolveExpression(expression, payload);
  }
  return result;
}

/**
 * 2. call — HTTP request to an external service.
 *
 * Config references: {{config.X}} resolved from environment.
 * Returns response body as JSON. Non-2xx throws.
 */
async function executeCall(
  config: BehaviorConfig,
  payload: any,
  ctx: BehaviorContext
): Promise<any> {
  const { url, method, headers, body, timeout } = config.fields;

  // Resolve config references in URL and header values
  const resolvedUrl = typeof url === 'string'
    ? resolveConfigReferences(url, ctx.config)
    : url;

  const resolvedHeaders: Record<string, string> = {};
  if (headers && typeof headers === 'object') {
    for (const [key, value] of Object.entries(headers)) {
      const resolved = resolveExpression(value, payload, ctx.config);
      const headerStr = typeof resolved === 'string'
        ? resolved
        : String(resolved);
      resolvedHeaders[key] = headerStr;
    }
  }

  // Set Content-Type for JSON bodies
  const methodUpper = (method ?? 'GET').toUpperCase();
  if (methodUpper !== 'GET' && methodUpper !== 'DELETE' && !resolvedHeaders['Content-Type']) {
    resolvedHeaders['Content-Type'] = 'application/json';
  }

  // Resolve body — if no explicit body field, forward the entire payload
  const resolvedBody = body !== undefined
    ? resolveExpression(body, payload)
    : payload;

  const response = await fetch(resolvedUrl, {
    method: methodUpper,
    headers: resolvedHeaders,
    body: methodUpper !== 'GET' && methodUpper !== 'DELETE' ? JSON.stringify(resolvedBody) : undefined,
    signal: timeout ? AbortSignal.timeout(timeout) : undefined,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  }

  return response.json();
}

/**
 * 3. write — Write to a store.
 *
 * Intent: append | replace-all | upsert | delete
 * Output: passes input through unchanged (write is a side effect).
 */
async function executeWrite(
  config: BehaviorConfig,
  payload: any,
  ctx: BehaviorContext
): Promise<any> {
  const { store, intent } = config.fields;

  switch (intent) {
    case 'append':
      ctx.stateManager.write(store, payload);
      break;

    case 'replace-all':
      ctx.stateManager.setAll(store, Array.isArray(payload) ? payload : [payload]);
      break;

    case 'upsert': {
      // Upsert: update if item with same id exists, otherwise append
      const existing = ctx.stateManager.read(store);
      const idx = existing.findIndex(item => item.id === payload.id);
      if (idx >= 0) {
        ctx.stateManager.update(store, payload.id, payload);
      } else {
        ctx.stateManager.write(store, payload);
      }
      break;
    }

    case 'delete':
      if (payload.id) {
        ctx.stateManager.remove(store, payload.id);
      }
      break;

    default:
      throw new Error(`Unknown write intent: "${intent}". Must be: append, replace-all, upsert, or delete`);
  }

  // Emit data-written event after store mutation
  if (ctx.emitEvent) {
    ctx.emitEvent({ type: 'data-written', pieceId: store, payload: ctx.stateManager.read(store) });
  }

  return payload; // write passes through the data
}

/**
 * 4. route — Branch on a field value.
 *
 * Returns { branch: matchedName, data: payload }.
 * Default branch: `_` (underscore) as catch-all.
 */
async function executeRoute(
  config: BehaviorConfig,
  payload: any,
  _ctx: BehaviorContext
): Promise<any> {
  const { field, branches } = config.fields;

  if (!field) {
    throw new Error(`Route behavior on piece requires a 'field' property — got: ${JSON.stringify(config.fields)}`);
  }
  if (!branches || typeof branches !== 'object') {
    throw new Error(`Route behavior on piece requires a 'branches' object — got: ${JSON.stringify(branches)}`);
  }

  const rawValue = payload[field];
  if (rawValue === undefined || rawValue === null) {
    throw new Error(`Route behavior: field '${field}' not found in payload — available keys: ${Object.keys(payload).join(', ')}`);
  }

  const value = String(rawValue);
  const branch = branches[value] ?? branches['_'] ?? value;
  return { branch, data: payload };
}

/**
 * 5. pick — Select specific fields.
 *
 * Output: new object with only listed fields.
 */
async function executePick(
  config: BehaviorConfig,
  payload: any,
  _ctx: BehaviorContext
): Promise<any> {
  const fields: string[] = config.fields.fields;
  const result: Record<string, any> = {};
  for (const field of fields) {
    if (field in payload) {
      result[field] = payload[field];
    }
  }
  return result;
}

/**
 * 6. default — Fill missing fields with defaults.
 *
 * If field exists in input, kept. If absent, default applied.
 */
async function executeDefault(
  config: BehaviorConfig,
  payload: any,
  _ctx: BehaviorContext
): Promise<any> {
  const result = { ...payload };
  const values = config.fields.values;
  for (const [key, expression] of Object.entries(values)) {
    if (!(key in result) || result[key] === undefined) {
      result[key] = resolveExpression(expression, payload);
    }
  }
  return result;
}

/**
 * 7. template — Produce a string from a template.
 *
 * {{field}} references resolved from payload.
 * Output: single string.
 */
async function executeTemplate(
  config: BehaviorConfig,
  payload: any,
  _ctx: BehaviorContext
): Promise<any> {
  const template: string = config.fields.template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = payload[key];
    return val !== undefined ? String(val) : '';
  });
}

// ── Behavior Registry ───────────────────────────────────────

export const BEHAVIOR_HANDLERS: Record<string, BehaviorHandler> = {
  map: executeMap,
  call: executeCall,
  write: executeWrite,
  route: executeRoute,
  pick: executePick,
  default: executeDefault,
  template: executeTemplate,
};

/**
 * Execute a behavior by type. Looks up the handler, throws on unknown type.
 */
export async function executeBehavior(
  config: BehaviorConfig,
  payload: any,
  ctx: BehaviorContext
): Promise<any> {
  const handler = BEHAVIOR_HANDLERS[config.type];
  if (!handler) {
    throw new Error(`Unknown behavior type: "${config.type}". Must be one of: ${Object.keys(BEHAVIOR_HANDLERS).join(', ')}`);
  }
  return handler(config, payload, ctx);
}
