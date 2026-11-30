// ============================================================
// SHAPE CHECKER — Pure utility for contract shape validation
// ============================================================
//
// Answers: "does shape A satisfy shape B?"
// Used by grammars and language modules to validate contract
// compatibility on wires and handler output.
//
// No dependencies. Pure functions. Lives in engine because
// both grammar and language modules use it.

import type { ContractShape, ShapeValidationResult, ShapeError, FieldShape } from './types.js';

// ── ShapeChecker ────────────────────────────────────────────

export class ShapeChecker {
  /**
   * Check whether source has everything target requires.
   *
   * Rules:
   *   - Source has all required fields of target → compatible
   *   - Source has extra fields beyond target → compatible (consumer ignores)
   *   - Source missing a required field → incompatible
   *   - Field type differs → incompatible
   */
  isCompatible(source: ContractShape, target: ContractShape): ShapeValidationResult {
    const errors: ShapeError[] = [];
    const targetFields = new Map(target.fields.map(f => [f.name, f]));
    const sourceFields = new Map(source.fields.map(f => [f.name, f]));

    for (const targetField of target.fields) {
      const sourceField = sourceFields.get(targetField.name);

      if (!sourceField) {
        if (targetField.required) {
          errors.push({
            field: targetField.name,
            message: `Missing required field "${targetField.name}"`,
          });
        }
        continue;
      }

      // Type check
      if (sourceField.type !== targetField.type) {
        errors.push({
          field: targetField.name,
          message: `Field "${targetField.name}" type mismatch: expected ${targetField.type}, got ${sourceField.type}`,
        });
        continue;
      }

      // Enum check: if target constrains values, source values must be a subset
      if (targetField.values && targetField.values.length > 0) {
        if (!sourceField.values || sourceField.values.length === 0) {
          // Source has no enum constraint — can't guarantee compatibility
          errors.push({
            field: targetField.name,
            message: `Field "${targetField.name}" has no enum constraint but target requires values: [${targetField.values.join(', ')}]`,
          });
        } else {
          // All target values must be in source values
          const sourceValueSet = new Set(sourceField.values);
          for (const val of targetField.values) {
            if (!sourceValueSet.has(val)) {
              errors.push({
                field: targetField.name,
                message: `Field "${targetField.name}" missing enum value "${val}" (source has: [${sourceField.values.join(', ')}])`,
              });
            }
          }
        }
      }

      // `of` check for arrays and refs
      if (targetField.of && sourceField.of !== targetField.of) {
        errors.push({
          field: targetField.name,
          message: `Field "${targetField.name}" element type mismatch: expected ${targetField.of}, got ${sourceField.of ?? 'undefined'}`,
        });
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Validate a concrete value against a contract shape.
   * Checks field existence, type, required status, and enum values.
   */
  validate(value: any, contract: ContractShape): ShapeValidationResult {
    const errors: ShapeError[] = [];

    if (value === null || value === undefined) {
      for (const field of contract.fields) {
        if (field.required) {
          errors.push({
            field: field.name,
            message: `Missing required field "${field.name}" (value is ${value})`,
          });
        }
      }
      return { valid: errors.length === 0, errors };
    }

    if (typeof value !== 'object' || Array.isArray(value)) {
      return {
        valid: false,
        errors: [{ field: '', message: `Expected object, got ${Array.isArray(value) ? 'array' : typeof value}` }],
      };
    }

    for (const field of contract.fields) {
      const fieldValue = value[field.name];

      if (fieldValue === undefined || fieldValue === null) {
        if (field.required) {
          errors.push({
            field: field.name,
            message: `Missing required field "${field.name}"`,
          });
        }
        continue;
      }

      // Type check
      const typeError = checkFieldType(field, fieldValue);
      if (typeError) {
        errors.push({ field: field.name, message: typeError });
        continue;
      }

      // Enum check
      if (field.values && field.values.length > 0) {
        if (!field.values.includes(fieldValue)) {
          errors.push({
            field: field.name,
            message: `Field "${field.name}" value "${fieldValue}" not in allowed values: [${field.values.join(', ')}]`,
          });
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }
}

// ── Internal helpers ────────────────────────────────────────

function checkFieldType(field: FieldShape, value: any): string | null {
  switch (field.type) {
    case 'string':
      return typeof value === 'string' ? null : `expected string, got ${typeof value}`;
    case 'number':
      return typeof value === 'number' ? null : `expected number, got ${typeof value}`;
    case 'boolean':
      return typeof value === 'boolean' ? null : `expected boolean, got ${typeof value}`;
    case 'array':
      return Array.isArray(value) ? null : `expected array, got ${typeof value}`;
    case 'object':
      return (typeof value === 'object' && !Array.isArray(value)) ? null : `expected object, got ${Array.isArray(value) ? 'array' : typeof value}`;
    case 'ref':
      // ref is always an object
      return (typeof value === 'object' && !Array.isArray(value)) ? null : `expected object (ref), got ${typeof value}`;
    default:
      return null;
  }
}
