// ============================================================
// CONFIG RESOLVER — Resolves ${ENV_VAR} patterns in config
// ============================================================
//
// When app.yaml declares config like:
//   config:
//     url: "${SUPABASE_URL}"
//     key: "${SUPABASE_ANON_KEY}"
//
// The CLI must resolve those patterns before passing to
// language factories. Otherwise the factory gets the literal
// string "${SUPABASE_URL}" which it treats as a real URL.

/**
 * Resolve ${ENV_VAR} patterns in a config object.
 * Replaces each ${VAR_NAME} with process.env[VAR_NAME].
 * Warns if an env var is referenced but not set.
 * Returns undefined if config is undefined.
 */
export function resolveConfigEnvVars(config: Record<string, any> | undefined): Record<string, any> | undefined {
  if (!config) return config;
  const resolved: Record<string, any> = {};
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string') {
      resolved[key] = value.replace(/\$\{(\w+)\}/g, (_, varName: string) => {
        const envVal = process.env[varName];
        if (envVal === undefined) {
          console.warn(`  Warning: Config ${key} references \${${varName}} but env var is not set`);
          return value; // keep original if not found
        }
        return envVal;
      });
    } else {
      resolved[key] = value;
    }
  }
  return resolved;
}
