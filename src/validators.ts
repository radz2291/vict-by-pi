// ============================================================
// VALIDATORS — Structural + reference validation for layout blueprints
// ============================================================
//
// Layout types don't connect via edges — they form a tree.
// Edge validation always passes. Graph validation checks:
//   1. Screen IDs are unique
//   2. Every screen has a root container
//   3. Container invariants (variants need active key, children need items)
//   4. Overlay IDs are unique within a screen
//   5. Area names are unique within a screen
//   6. Piece references exist in the app-flow pool
//   7. Overlay trigger references point to valid overlays
//   8. Tabs have labels

import type {
  Screen,
  LayoutContainer,
  LayoutArea,
  LayoutNode,
  LayoutOverlay,
  ScreenAreaItem,
  LayoutValidationError,
  LayoutValidationResult,
} from './types.js';

import type { EngineEdge, EngineNode, ValidationResult } from '@vict/engine';

// ── Engine Grammar Validation (always passes) ───────────────

/**
 * Edge validation for layout grammar.
 * Layout types don't connect via engine edges, so this always passes.
 */
export function validateEdge(
  _edge: EngineEdge,
  _nodes: EngineNode[],
): ValidationResult {
  return { valid: true, errors: [] };
}

/**
 * Graph validation for layout grammar.
 * Layout contributes zero engine nodes and zero edges, so this always passes.
 * Structural validation happens in validateLayoutBlueprint().
 */
export function validateGraph(
  _nodes: EngineNode[],
  _edges: EngineEdge[],
): ValidationResult {
  return { valid: true, errors: [] };
}

// ── Layout Blueprint Validation ──────────────────────────────

/**
 * Validate a parsed layout blueprint.
 * Checks structural integrity and reference validity.
 * Optionally validates piece references against an app-flow pool.
 */
export function validateLayoutBlueprint(
  screens: Screen[],
  piecePool?: Map<string, any>,
): LayoutValidationResult {
  const errors: LayoutValidationError[] = [];

  // 1. Screen IDs are unique
  const screenIds = new Set<string>();
  for (const screen of screens) {
    if (screenIds.has(screen.id)) {
      errors.push({
        message: `Duplicate screen ID: "${screen.id}"`,
        screenId: screen.id,
      });
    }
    screenIds.add(screen.id);
  }

  // 2. Every screen has a root container
  for (const screen of screens) {
    if (!screen.root) {
      errors.push({
        message: `Screen "${screen.id}" must have a root container`,
        screenId: screen.id,
      });
    }

    // Validate the tree
    const overlayIds = new Set<string>();
    const areaNames = new Set<string>();

    // Collect overlay IDs
    for (const overlay of screen.overlays) {
      if (overlayIds.has(overlay.id)) {
        errors.push({
          message: `Duplicate overlay ID "${overlay.id}" in screen "${screen.id}"`,
          screenId: screen.id,
          overlayId: overlay.id,
        });
      }
      overlayIds.add(overlay.id);
    }

    // Validate tree structure
    validateLayoutNode(screen.root, screen.id, errors, overlayIds, areaNames, piecePool);

    // Validate overlays
    for (const overlay of screen.overlays) {
      validateItems(overlay.items ?? [], screen.id, errors, overlayIds, piecePool, overlay.id);
    }

    // 7. Area names are unique within a screen
    // (already collected during validateLayoutNode)
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

// ── Tree Walkers ────────────────────────────────────────────

function validateLayoutNode(
  node: LayoutNode,
  screenId: string,
  errors: LayoutValidationError[],
  overlayIds: Set<string>,
  areaNames: Set<string>,
  piecePool?: Map<string, any>,
): void {
  if ('direction' in node) {
    // Container
    validateContainer(node, screenId, errors, overlayIds, areaNames, piecePool);
  } else if ('name' in node) {
    // Area
    validateArea(node, screenId, errors, overlayIds, areaNames, piecePool);
  }
}

function validateContainer(
  container: LayoutContainer,
  screenId: string,
  errors: LayoutValidationError[],
  overlayIds: Set<string>,
  areaNames: Set<string>,
  piecePool?: Map<string, any>,
): void {
  // 3. Container invariants
  if (container.variants) {
    // If variants is present, active must name one of the variant keys
    if (container.active && !(container.active in container.variants)) {
      errors.push({
        message: `Container active variant "${container.active}" not found in variants. Available: ${Object.keys(container.variants).join(', ')}`,
        screenId,
      });
    }

    // Validate each variant's children
    for (const [variantName, children] of Object.entries(container.variants)) {
      if (!Array.isArray(children) || children.length === 0) {
        errors.push({
          message: `Variant "${variantName}" must have non-empty children`,
          screenId,
        });
      }
      for (const child of children) {
        validateLayoutNode(child, screenId, errors, overlayIds, areaNames, piecePool);
      }
    }
  } else {
    // No variants — children must be present and non-empty
    if (!container.children || container.children.length === 0) {
      errors.push({
        message: `Container must have either "variants" or non-empty "children"`,
        screenId,
      });
    } else {
      for (const child of container.children) {
        validateLayoutNode(child, screenId, errors, overlayIds, areaNames, piecePool);
      }
    }
  }
}

function validateArea(
  area: LayoutArea,
  screenId: string,
  errors: LayoutValidationError[],
  overlayIds: Set<string>,
  areaNames: Set<string>,
  piecePool?: Map<string, any>,
): void {
  // 7. Area names are unique within a screen
  if (areaNames.has(area.name)) {
    errors.push({
      message: `Duplicate area name "${area.name}" in screen "${screenId}"`,
      screenId,
      areaName: area.name,
    });
  }
  areaNames.add(area.name);

  // Validate items
  if (area.items) {
    validateItems(area.items, screenId, errors, overlayIds, piecePool);
  }

  // 8. Tabs have labels
  if (area.tabs) {
    for (const tab of area.tabs) {
      if (!tab.label || typeof tab.label !== 'string') {
        errors.push({
          message: `Tab in area "${area.name}" must have a non-empty "label"`,
          screenId,
          areaName: area.name,
        });
      }
      validateItems(tab.items, screenId, errors, overlayIds, piecePool);
    }
  }
}

function validateItems(
  items: ScreenAreaItem[],
  screenId: string,
  errors: LayoutValidationError[],
  overlayIds: Set<string>,
  piecePool?: Map<string, any>,
  overlayId?: string,
): void {
  for (const item of items) {
    switch (item.kind) {
      case 'output':
        // 6. Piece references exist
        if (piecePool && !piecePool.has(item.id)) {
          errors.push({
            message: `Output references piece "${item.id}" which does not exist in the app-flow pool`,
            screenId,
            pieceId: item.id,
          });
        }
        // Also validate containsInputs references
        if (item.containsInputs && piecePool) {
          for (const inputId of item.containsInputs) {
            if (!piecePool.has(inputId)) {
              errors.push({
                message: `Output contains-inputs references piece "${inputId}" which does not exist in the app-flow pool`,
                screenId,
                pieceId: inputId,
              });
            }
          }
        }
        // Validate itemActions references
        if (item.itemActions && piecePool) {
          for (const actionId of item.itemActions) {
            if (!piecePool.has(actionId)) {
              errors.push({
                message: `Output item-actions references piece "${actionId}" which does not exist in the app-flow pool`,
                screenId,
                pieceId: actionId,
              });
            }
          }
        }
        // Validate itemTap reference
        if (item.itemTap && piecePool && !piecePool.has(item.itemTap)) {
          errors.push({
            message: `Output item-tap references piece "${item.itemTap}" which does not exist in the app-flow pool`,
            screenId,
            pieceId: item.itemTap,
          });
        }
        break;

      case 'overlay-trigger':
        // 7. Overlay trigger references point to valid overlays on same screen
        if (!overlayIds.has(item.overlay)) {
          errors.push({
            message: `Overlay trigger references overlay "${item.overlay}" which is not defined on this screen`,
            screenId,
            overlayId: item.overlay,
          });
        }
        break;

      // heading, separator, variant-switcher — no external references
    }
  }
}