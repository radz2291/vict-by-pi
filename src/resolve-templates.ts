// ============================================================
// RESOLVE TEMPLATES — {{payload.field}} resolution
// ============================================================
//
// Walks a value (string, object, nested) and replaces
// {{payload.fieldName}} patterns with values from the payload.
// Missing fields keep the template literal (intentional —
// Supabase will reject it, giving a clear error).

const TEMPLATE_PATTERN = /\{\{([\w.]+)\}\}/g;

/**
 * Resolve all `{{payload.field}}` templates in a value.
 * Walks strings, arrays, and nested objects recursively.
 *
 * - If a template references a missing payload field, the template
 *   is kept as a literal string (not replaced, not removed).
 * - This makes debugging easy: the un-resolved template surface in
 *   the Supabase error message, showing exactly what's missing.
 */
export function resolveTemplates(value: any, payload: any): any {
  if (value === null || value === undefined) return value;

  // String: find and replace templates
  if (typeof value === 'string') {
    return resolveString(value, payload);
  }

  // Array: resolve each element
  if (Array.isArray(value)) {
    return value.map(item => resolveTemplates(item, payload));
  }

  // Object: resolve each value
  if (typeof value === 'object') {
    const resolved: Record<string, any> = {};
    for (const [key, val] of Object.entries(value)) {
      resolved[key] = resolveTemplates(val, payload);
    }
    return resolved;
  }

  // Number, boolean: return as-is
  return value;
}

/**
 * Resolve templates in a single string.
 * `{{fieldName}}` → payload[fieldName]
 * `{{payload.fieldName}}` → payload[fieldName] (payload. prefix stripped)
 * `{{nested.path}}` → payload.nested.path (dot notation)
 */
function resolveString(str: string, payload: any): string {
  return str.replace(TEMPLATE_PATTERN, (_match, fieldPath: string) => {
    // Strip optional 'payload.' prefix — the payload IS the root object
    const resolvedPath = fieldPath.startsWith('payload.')
      ? fieldPath.slice('payload.'.length)
      : fieldPath;
    const value = getNestedValue(payload, resolvedPath);
    if (value === undefined) {
      // Keep template literal — Supabase will reject it with a clear error
      return `{{${fieldPath}}}`;
    }
    return String(value);
  });
}

/**
 * Get a nested value from an object using dot notation.
 * `getNestedValue({a: {b: 1}}, 'a.b')` → 1
 */
export function getNestedValue(obj: any, path: string): any {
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