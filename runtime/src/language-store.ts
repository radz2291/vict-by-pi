// ============================================================
// LANGUAGE STORE — Provides language inspection + validation
// ============================================================
//
// Holds parsed grammar data for all loaded languages.
// Powers the /language HTTP surface and agent CLI commands.
// Uses @vict/grammar for parsing and validation.

import { parseGrammar } from '@vict/grammar';
import type { ParsedGrammar, CrossConnection } from '@vict/grammar';
import type { LanguageSummary, LanguageDetail, LanguageValidateResult } from './types.js';

// ── Language Store ──────────────────────────────────────────

export class LanguageStore {
  private languages = new Map<string, ParsedGrammar>();
  private crossConnections: CrossConnection[] = [];
  private typeOwnership = new Map<string, string>(); // type name → language id
  private fallbackLanguages = new Set<string>(); // languages using pass-through processor
  private bootErrors = new Map<string, string>(); // language id → boot error message

  /** Register a parsed grammar as a known language */
  register(parsed: ParsedGrammar): void {
    this.languages.set(parsed.id, parsed);
    // Track type ownership
    for (const t of parsed.types) {
      this.typeOwnership.set(t.name, parsed.id);
    }
  }

  /** Mark a language as using fallback/pass-through processor */
  markFallback(languageId: string): void {
    this.fallbackLanguages.add(languageId);
  }

  /** Record a boot error for a language */
  recordBootError(languageId: string, error: string): void {
    this.bootErrors.set(languageId, error);
  }

  /** Get the boot status of a language */
  getStatus(languageId: string): string {
    if (this.fallbackLanguages.has(languageId)) return 'fallback';
    if (this.bootErrors.has(languageId)) return 'degraded';
    return 'ready';
  }

  /** Check if a language is using fallback processor */
  isFallback(languageId: string): boolean {
    return this.fallbackLanguages.has(languageId);
  }

  /** Register cross-connections (from app.yaml) */
  setCrossConnections(connections: CrossConnection[]): void {
    this.crossConnections = connections;
  }

  /** List all loaded languages with summary */
  list(): LanguageSummary[] {
    const result: LanguageSummary[] = [];
    for (const [, parsed] of this.languages) {
      const status = this.getStatus(parsed.id);
      const entry: LanguageSummary = {
        id: parsed.id,
        typeCount: parsed.types.length,
        types: parsed.types.map(t => t.name),
        contractCount: parsed.contracts?.length ?? 0,
        behaviorCount: parsed.behaviors?.length ?? 0,
        effectCount: parsed.effectTypes?.length ?? 0,
      };
      if (status !== 'ready') {
        entry.status = status;
        const bootError = this.bootErrors.get(parsed.id);
        if (bootError) entry.bootError = bootError;
      }
      result.push(entry);
    }
    return result;
  }

  /** Full detail of one language by ID */
  get(id: string): LanguageDetail | null {
    const parsed = this.languages.get(id);
    if (!parsed) return null;

    // Compute cross-language connections for this language's types
    const crossConnectionsForLang = this.crossConnections.filter(
      cc => cc.from.startsWith(`${id}.`) || cc.to.startsWith(`${id}.`)
    );
    const crossConnectsTo: Record<string, string[]> = {};
    for (const cc of crossConnectionsForLang) {
      const [fromLang, fromType] = cc.from.split('.');
      const [toLang, toType] = cc.to.split('.');
      if (fromLang === id) {
        if (!crossConnectsTo[fromType]) crossConnectsTo[fromType] = [];
        crossConnectsTo[fromType].push(`${toType} (${toLang})`);
      }
      if (toLang === id) {
        if (!crossConnectsTo[toType]) crossConnectsTo[toType] = [];
        crossConnectsTo[toType].push(`${fromType} (${fromLang}) [incoming]`);
      }
    }

    // Enrich types with cross-language connections
    const types = parsed.types.map(t => ({
      name: t.name,
      description: t.description,
      connectsTo: [
        ...t.connectsTo,
        ...(crossConnectsTo[t.name] ?? []),
      ],
      properties: t.properties.map(p => ({
        name: p.name,
        description: p.description,
        values: p.values,
        type: p.type,
      })),
      processor: t.processor,
      outputFormat: t.outputFormat,
      requirements: (t as any).requirements,
    }));

    return {
      id: parsed.id,
      types,
      validConnections: parsed.validConnections,
      contracts: parsed.contracts?.map(c => ({
        name: c.name,
        fields: c.fields.map(f => ({
          name: f.name,
          type: f.type,
          required: f.required,
          values: f.values,
          of: f.of,
          description: f.description,
        })),
      })),
      behaviors: parsed.behaviors?.map(b => ({
        name: b.name,
        description: b.description,
        body: b.body,
        fields: b.fields,
      })),
      guide: parsed.guide,
      crossConnections: crossConnectionsForLang,
      fallback: this.fallbackLanguages.has(parsed.id) ? true : undefined,
      status: this.getStatus(parsed.id) === 'ready' ? undefined : this.getStatus(parsed.id),
      bootError: this.bootErrors.get(parsed.id) ?? undefined,
    };
  }

  /** Validate a proposed grammar.yaml without loading it */
  validate(yaml: string): LanguageValidateResult {
    const errors: Array<{ message: string }> = [];
    const warnings: Array<{ type?: string; message: string; existingLanguage?: string }> = [];

    // 1. Parse
    let parsed: ParsedGrammar;
    try {
      parsed = parseGrammar(yaml);
    } catch (err) {
      return {
        valid: false,
        types: [],
        errors: [{ message: err instanceof Error ? err.message : String(err) }],
        warnings: [],
      };
    }

    // 2. Check required sections
    if (!parsed.types || parsed.types.length === 0) {
      errors.push({ message: 'Grammar must define at least one type' });
    }

    // 2b. Check for missing name on types and duplicate type names within this grammar
    const seenNames = new Set<string>();
    for (const t of parsed.types) {
      if (!t.name) {
        errors.push({ message: 'Type definition missing required "name" field' });
      } else {
        if (seenNames.has(t.name)) {
          errors.push({ message: `Duplicate type name "${t.name}" in grammar` });
        }
        seenNames.add(t.name);
      }
    }

    // 3. Check type name collisions with existing languages
    const existingTypes = new Map<string, string>(); // type name → language id
    for (const [, lang] of this.languages) {
      for (const t of lang.types) {
        existingTypes.set(t.name, lang.id);
      }
    }

    for (const t of parsed.types) {
      const existingLang = existingTypes.get(t.name);
      if (existingLang) {
        warnings.push({
          type: 'collision',
          message: `Type '${t.name}' collides with existing type in ${existingLang}`,
          existingLanguage: existingLang,
        });
      }
    }

    // 4. Self-consistency: do all connectsTo references exist within this grammar?
    const typeNames = new Set(parsed.types.filter(t => t.name).map(t => t.name));
    for (const t of parsed.types) {
      if (!t.name) continue; // skip types with no name (already errored)
      for (const target of t.connectsTo) {
        if (!typeNames.has(target)) {
          errors.push({
            message: `Type '${t.name}' connectsTo '${target}' which does not exist in this grammar`,
          });
        }
      }
    }

    // 5. Do declared connections reference real types?
    for (const [from, to] of parsed.validConnections) {
      if (!typeNames.has(from)) {
        errors.push({
          message: `Connection references unknown type '${from}'`,
        });
      }
      if (!typeNames.has(to)) {
        errors.push({
          message: `Connection references unknown type '${to}'`,
        });
      }
    }

    return {
      valid: errors.length === 0,
      types: parsed.types.map(t => t.name),
      errors,
      warnings,
    };
  }

  /** Get all registered language IDs */
  ids(): string[] {
    return [...this.languages.keys()];
  }

  /** Look up which language owns a type by name */
  getOwner(typeName: string): string | undefined {
    return this.typeOwnership.get(typeName);
  }

  /** Find which language owns a given piece by its type */
  getOwnerForPiece(piece: { type: string }): string | undefined {
    return this.typeOwnership.get(piece.type);
  }
}
