# Layout Grammar — Specification
## Buildable spec for a spatial arrangement grammar

---

## OVERVIEW

A grammar that declares how an app's content is arranged on screen. Layout types are a parallel tree — they reference app-flow pieces by ID but don't participate in the engine's delivery loop. The grammar provides vocabulary, parsing, validation, rendering, and interactive state management.

Package: `@vict/layout`
Depends on: `@vict/engine` only
Grammar ID: `layout`

---

## GRAMMAR TYPES

The layout grammar defines three structural types. These are not engine nodes with edge connections. They're vocabulary for validation and self-description.

### container

A box that arranges children in a direction. Nestable. Supports variant switching.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `direction` | `row` \| `column` | yes | How children are arranged |
| `variants` | map of string → children | no | Named child sets, one active at a time |
| `active` | string | no | Default variant name. Defaults to first variant. |
| `width` | number | no | Fixed width in pixels |
| `height` | number | no | Fixed height in pixels |
| `flex` | number | no | Flex grow value |
| `min` | number | no | Minimum size |
| `max` | number | no | Maximum size |
| `resizable` | boolean | no | User can drag to resize |

**Invariant:** If `variants` is present, `active` must name one of the variant keys. If `variants` is absent, `children` must be present and non-empty.

**Variant behavior:** Only one variant set renders at a time. Switching variants is an interactive state change managed by `LayoutEngine`. The `variant-switcher` screen item provides UI control.

### area

A leaf region that holds content items. This is where app-flow outputs render.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `name` | string | yes | Area identifier. Used for collapse keys, tab keys, and debugging. |
| `items` | list of ScreenAreaItem | no | Content items to render |
| `tabs` | list of `{label: string, items: ScreenAreaItem[]}` | no | Tab sets within the area |
| `scroll` | boolean | no | Whether the area scrolls its content |
| `sticky` | `top` \| `bottom` | no | Pin the area to an edge |
| `collapsible` | boolean | no | Can collapse to a thin strip |
| `resizable` | boolean | no | User can drag to resize |
| `flex` | number | no | Flex grow value |
| `width` | number | no | Fixed width in pixels |
| `height` | number | no | Fixed height in pixels |
| `min` | number | no | Minimum size (used when collapsed) |
| `max` | number | no | Maximum size when expanded |

**Invariant:** An area cannot have both `items` and `tabs` at the root level. If `tabs` is present, each tab provides its own `items`. If the area has both top-level `items` and `tabs`, the `items` render above the tab bar.

**Collapse behavior:** When a collapsible area is collapsed, it renders a `collapsed-strip` item instead of its full content. The strip shows the area name rotated 90° and a toggle button. `LayoutEngine.toggleCollapse(areaName, screenId)` toggles state.

### overlay

A floating layer on top of the screen.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `id` | string | yes | Overlay identifier. Used for open/close state and trigger references. |
| `anchor` | `left` \| `right` \| `top` \| `bottom` \| `center` | yes | Where the overlay appears |
| `items` | list of ScreenAreaItem | no | Content items inside the overlay |
| `width` | number | no | Width in pixels |
| `height` | number | no | Height in pixels |
| `blocking` | boolean | no | Whether it blocks interaction behind it. Defaults to `false` for side anchors, `true` for center. |
| `trigger` | string | no | What action opens this overlay. If set, an `overlay-trigger` item is automatically added to chrome. |
| `scroll` | boolean | no | Whether overlay content scrolls |
| `label` | string | no | Display label shown in triggers and collapsed state |

**Behavior:** Overlays have open/close state managed by `LayoutEngine`. Opening an overlay emits a state change. Closing an overlay can happen via the overlay trigger, a backdrop click (if blocking), or programmatically.

---

## SCREEN AREA ITEMS

Items are the content inside areas and overlays. They are NOT grammar types — they're a vocabulary for the layout tree's leaf content.

### output

Renders an app-flow output piece.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `type` | `"output"` | yes | Item type discriminator |
| `id` | string | yes | Piece ID from the app-flow pool |

Validation: the piece ID must exist in the app-flow pool.

### heading

Static text heading.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `type` | `"heading"` | yes | Item type discriminator |
| `text` | string | yes | Heading text |

### separator

Visual divider. No properties beyond `type`.

### variant-switcher

Interactive control to switch between container variants. No additional properties — the renderer resolves available variants from the container at runtime.

### overlay-trigger

A button/control that opens an overlay.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `type` | `"overlay-trigger"` | yes | Item type discriminator |
| `overlay` | string | yes | ID of the overlay to toggle |

Validation: overlay ID must reference an overlay defined on the same screen.

---

## BLUEPRINT FORMAT (layout.yaml)

The layout blueprint defines screens — named arrangements of containers, areas, and overlays.

```yaml
app:
  name: "My App"
  description: "Description of the app"

grammar: layout

screens:
  - id: <screen-id>
    does: <human description>
    root:                    # Layout tree root — a container
      direction: row | column
      width?: number
      height?: number
      flex?: number
      min?: number
      max?: number
      resizable?: boolean
      active?: string        # Default variant
      variants?:             # Named child sets
        <variant-name>:
          - area: <area-name>
            ...
          - container:
              direction: row
              children: [...]
      children?:             # If no variants
        - area: <name>
          ...
        - container:
            direction: row
            children: [...]
    overlays?:
      - id: <overlay-id>
        anchor: left | right | top | bottom | center
        items: [...]
        width?: number
        height?: number
        blocking?: boolean
        trigger?: string
        scroll?: boolean
        label?: string

  - id: <screen-id-2>
    ...
```

### Area shorthand

Areas can be declared inline (with `area:` key) or as nested containers (with `container:` key):

```yaml
children:
  # Inline area
  - area: messages
    flex: 1
    scroll: true
    items:
      - type: output
        id: chat-messages

  # Nested container
  - container:
      direction: row
      children:
        - area: sidebar
            width: 280
            items: [...]
        - area: main
            flex: 1
            items: [...]
```

### Item shorthand

Items inside areas and overlays:

```yaml
items:
  - type: output
    id: chat-messages
  - type: heading
    text: "Chat"
  - type: separator
  - type: variant-switcher
  - type: overlay-trigger
    overlay: conversations
  - type: output
    id: controls-bar
    contains-inputs:        # Embed input pieces inside an output area
      - model-selector
      - thinking-tap
    item-actions:           # Wire input pieces to list item actions
      - delete-msg
    item-tap: send-tap      # Wire a tap input to list item clicks
```

### Full example — Three-panel layout with overlay

```yaml
app:
  name: "My App"
  description: "Three-panel layout with activity overlay"

grammar: layout

screens:
  - id: focus
    does: "Three-panel layout — sidebar, main, context"
    root:
      direction: row
      children:
        - area: agent-panel
          width: 320
          min: 36
          max: 600
          collapsible: true
          scroll: true
          items:
            - type: output
              id: agent-chat

        - area: workspace
          flex: 1
          items:
            - type: output
              id: workspace-tabs

        - area: context-panel
          width: 280
          min: 36
          max: 500
          collapsible: true
          scroll: true
          items:
            - type: output
              id: context-info

    overlays:
      - id: conversations
        anchor: left
        width: 288
        scroll: true
        label: "Activity"
        items:
          - type: output
            id: session-browser

  - id: studio
    does: "Studio layout — panels plus bottom strip"
    root:
      direction: column
      children:
        - container:
            direction: row
            children:
              - area: sidebar
                width: 320
                min: 36
                max: 600
                collapsible: true
                scroll: true
                items:
                  - type: output
                    id: sidebar-content

              - area: workspace
                flex: 1
                items:
                  - type: output
                    id: workspace-tabs

              - area: context-panel
                width: 280
                min: 36
                max: 500
                collapsible: true
                scroll: true
                items:
                  - type: output
                    id: context-info

        - area: toolchain
          height: 160
          min: 32
          max: 300
          scroll: false
          items:
            - type: output
              id: tool-chain

    overlays:
      - id: activity
        anchor: left
        width: 288
        scroll: true
        label: "Activity"
        items:
          - type: output
            id: activity-feed
```

---

## PARSER

The layout grammar owns its parser.

### `parseLayoutBlueprint(yamlString: string): ParsedLayoutBlueprint`

```typescript
interface ParsedLayoutBlueprint {
  app: { name: string; description: string };
  screens: Screen[];
}
```

The parser reads YAML, maps to `Screen` objects (with `LayoutContainer`, `LayoutArea`, `LayoutOverlay` trees), and returns typed structure. It does not validate piece references — that's the validator's job.

### YAML to type mapping

**Container:**
```typescript
mapContainer(yc: YamlLayoutContainer): LayoutContainer
```
- `direction` → required
- `children` → mapped recursively via `mapLayoutChild()`
- `variants` → mapped: each variant maps its children recursively
- `active` → defaults to first variant key if variants present
- Sizing properties (`width`, `height`, `flex`, `min`, `max`, `resizable`) → optional

**Area:**
```typescript
mapArea(ya: YamlLayoutArea): LayoutArea
```
- `name` (from `area:` key) → required
- `items` → mapped via `mapScreenItem()`
- `tabs` → mapped: each tab has `label` and `items`
- Sizing and behavior properties → optional

**Overlay:**
```typescript
mapOverlay(yo: YamlLayoutOverlay): LayoutOverlay
```
- `id` → required
- `anchor` → required, defaults to `center`
- `items` → mapped via `mapScreenItem()`
- Sizing and behavior properties → optional

**Screen items:**
```typescript
mapScreenItem(item: YamlScreenItem): ScreenAreaItem
```
- `type: "output"` → `{ type: 'output', id, itemActions?, itemTap?, containsInputs? }`
- `type: "heading"` → `{ type: 'heading', text }`
- `type: "separator"` → `{ type: 'separator' }`
- `type: "variant-switcher"` → `{ type: 'variant-switcher' }`
- `type: "overlay-trigger"` → `{ type: 'overlay-trigger', overlay }`

---

## VALIDATORS

### Edge validation

Layout types don't connect via edges. Edge validation always returns `{ valid: true }` because layout nodes don't have `connectsTo` rules — they form a tree, not a graph.

### Graph validation

Graph validation checks:

1. **Screen IDs are unique.** Two screens with the same `id` → error.
2. **Every screen has a root container.** Missing `root` → error.
3. **Container invariants.** If `variants` is present, `active` must name an existing key. If `variants` is absent, `children` must be non-empty.
4. **Overlay IDs are unique within a screen.** Duplicate overlay `id` → error.
5. **Piece references exist.** Every `output.id`, `contains-inputs` reference, `item-actions` reference, and `item-tap` reference must exist in the app-flow pool.
6. **Overlay trigger references.** Every `overlay-trigger.overlay` must reference an overlay defined on the same screen.
7. **Area names are unique within a screen.** Two areas named `messages` in the same screen → error.
8. **Tabs have labels.** Every tab must have a non-empty `label`.

### Cross-grammar validation

When layout and app-flow are composed in `app.yaml`, the layout validator needs access to the app-flow piece pool to validate reference integrity. This happens during `bootMulti()` — after both grammars are loaded, the combined validator checks that every piece ID referenced in layout screens exists in the merged pool.

---

## RENDERER

The Renderer takes parsed screens and produces a renderable tree.

### `Renderer`

```typescript
class Renderer {
  constructor(pieceMap: Map<string, Piece>);

  buildScreens(): RenderableScreen[];
  resolveScreen(screen: RenderableScreen, state: LayoutState): ResolvedTree;
  getPiece(id: string): Piece | undefined;
  getScreenInputs(): Piece[];
}
```

### Renderable types

The renderer converts parsed layout trees into renderable trees that adapters walk:

```typescript
type RenderableItem =
  | { kind: 'heading'; text: string }
  | { kind: 'separator' }
  | { kind: 'output'; pieceId: string; piece: Piece; format: string; source?: string; display?: string; component?: string; itemActions?: string[]; itemTap?: string; containsInputs?: string[] }
  | { kind: 'variant-switcher'; variants: string[]; active: string }
  | { kind: 'tab-bar'; tabs: { label: string }[]; activeTab: number; areaName: string }
  | { kind: 'collapsed-strip'; areaName: string }
  | { kind: 'overlay'; overlayId: string; anchor: string; width?: number; height?: number; blocking: boolean; scroll: boolean; items: RenderableItem[] }
  | { kind: 'overlay-trigger'; overlayId: string; anchor: string; label: string }
  | { kind: 'missing'; message: string };

interface RenderableArea {
  name: string;
  items: RenderableItem[];
  flex?: number; width?: number; height?: number; min?: number; max?: number;
  scroll?: boolean; sticky?: 'top' | 'bottom';
  collapsible?: boolean; resizable?: boolean;
  tabs?: { label: string; items: RenderableItem[] }[];
}

interface RenderableContainer {
  direction: 'row' | 'column';
  children: RenderableNode[];
  width?: number; height?: number; flex?: number; min?: number; max?: number;
  resizable?: boolean;
  variants?: Record<string, RenderableNode[]>;
  activeVariant?: string;
}

interface RenderableOverlay {
  id: string;
  anchor: 'left' | 'right' | 'top' | 'bottom' | 'center';
  items: RenderableItem[];
  width?: number; height?: number;
  blocking?: boolean; trigger?: string; scroll?: boolean; label?: string;
}

type RenderableNode = RenderableContainer | RenderableArea;

interface RenderableScreen {
  screenId: string;
  does: string;
  root: RenderableContainer;
  overlays: RenderableOverlay[];
}
```

### Resolved tree

The `resolveScreen()` method bakes in interactive state from `LayoutEngine`:

```typescript
interface ResolvedTree {
  screenId: string;
  children: ResolvedNode[];         // ResolvedContainer | ResolvedArea
  overlays: ResolvedOverlay[];
  chromeItems: RenderableItem[];    // overlay triggers
}
```

- **Active variant resolution:** If a container has variants, only the active variant's children appear in the resolved tree.
- **Collapse resolution:** If a collapsible area is collapsed, it renders as a `collapsed-strip` item instead of full content.
- **Tab resolution:** If an area has tabs, the resolved tree includes a `tab-bar` item followed by the active tab's items.
- **Overlay state:** Each overlay includes `isOpen` boolean from LayoutEngine.

The resolved tree is what the adapter (Svelte page, dockview bridge, etc.) walks to render.

---

## LAYOUT ENGINE

Manages interactive state per screen.

```typescript
class LayoutEngine {
  // Variants
  getActiveVariant(screenId: string): string | undefined;
  switchVariant(screenId: string, variantName: string): void;
  getVariantNames(container: RenderableContainer): string[];

  // Overlays
  isOverlayOpen(id: string): boolean;
  toggleOverlay(id: string): boolean;
  openOverlay(id: string): void;
  closeOverlay(id: string): void;
  closeAllOverlays(): void;

  // Collapse
  isCollapsed(areaName: string, screenId: string, variantName?: string): boolean;
  toggleCollapse(areaName: string, screenId: string, variantName?: string): boolean;

  // Tabs
  getTabIndex(key: string): number;
  setTabIndex(key: string, index: number): void;

  // Lifecycle
  resetForScreen(screenId: string): void;
  onChange(listener: () => void): void;
}
```

Every mutation calls `notify()` which triggers the listener. The adapter (Svelte page) subscribes to state changes and re-resolves the tree.

Navigation resets overlay state but preserves collapse state (collapse is per-screen:variant).

---

## GRAMMAR IMPLEMENTATION

The layout grammar implements `GrammarDefinition` but its types don't use the delivery loop.

### `processNode`

Passthrough. Layout nodes don't transform data. Returns:

```typescript
async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
  return { result: payload, targets: [] };
}
```

No targets because layout types have no outgoing edges. This is the correct behavior — layout is structural, not behavioral.

### `validateEdge`

Always valid. Layout types don't have connection rules between them.

### `validateGraph`

Performs the structural validations listed in the Validators section above.

### `types` and `validConnections`

```typescript
readonly types = ['container', 'area', 'overlay'];
readonly validConnections = [];  // no edges between layout types
```

---

## BOOT FACTORY

```typescript
interface LayoutEntryConfig {
  layoutYaml: string;        // layout blueprint YAML
  appFlowPieces?: Piece[];   // app-flow pieces for cross-reference validation
}

function createLayoutEntry(config: LayoutEntryConfig): LayoutEntry {
  const parsed = parseLayoutBlueprint(config.layoutYaml);
  const grammar = new LayoutGrammar({ pieces: config.appFlowPieces });

  return {
    grammar,
    parsedBlueprint: {
      engine: {                     // Empty — no nodes or edges for the engine
        grammar: 'layout',
        nodes: [],
        edges: [],
      },
      pieces: [],                   // Layout doesn't contribute pieces to the pool
      flows: [],
      effects: [],
    },
    checkParser: (yaml) => {
      const p = parseLayoutBlueprint(yaml);
      return {
        engine: { grammar: 'layout', nodes: [], edges: [] },
        pieces: [],
        flows: [],
        effects: [],
      };
    },
    screens: parsed.screens,        // Layout-specific: screens go here
  };
}
```

**Key detail:** The layout grammar contributes **zero engine nodes and zero edges**. Its data lives entirely in the parallel tree (screens). The engine graph is for app-flow. The layout tree is for the renderer. They compose through shared piece IDs, not through graph edges.

---

## MULTI-GRAMMAR COMPOSITION WITH APP-FLOW

```yaml
# app.yaml
app:
  name: My App
  description: App description

grammars:
  - id: layout
    file: layout-grammar.yaml
  - id: app-flow
    file: grammar.yaml

blueprints:
  - grammar: layout
    file: layout.yaml
  - grammar: app-flow
    file: blueprint.yaml

cross-connections: []
```

No cross-connections needed. Layout references app-flow pieces by ID. App-flow references layout screens via `goesTo` on input pieces.

### Boot sequence with layout

```typescript
import { bootMulti } from '@vict/runtime';
import { createAppFlowEntry } from '@vict/app-flow';
import { createLayoutEntry } from '@vict/layout';

const layoutYaml = readFileSync('layout.yaml', 'utf-8');
const appFlowYaml = readFileSync('blueprint.yaml', 'utf-8');
const grammarYaml = readFileSync('grammar.yaml', 'utf-8');

const appFlowEntry = createAppFlowEntry({
  grammarYaml,
  blueprintYaml: appFlowYaml,
  handlers: { ... },
});

const layoutEntry = createLayoutEntry({
  layoutYaml,
  appFlowPieces: appFlowEntry.parsedBlueprint.pieces,  // for validation
});

const app = await bootMulti({
  appYaml: readFileSync('app.yaml', 'utf-8'),
  grammars: {
    'layout': layoutEntry,
    'app-flow': appFlowEntry,
  },
});

// Access layout-specific APIs
const screens = layoutEntry.screens;
const renderer = new Renderer(/* piece map from app-flow */);
const renderableScreens = renderer.buildScreens();
const layoutEngine = new LayoutEngine();
```

### Navigation

App-flow inputs can reference layout screens via the `goesTo` property. When the runner processes an input with `goesTo: 'settings'`, it emits a `navigation-request` event. The adapter listens for this event and switches the active screen, resetting layout engine state.

The `goesTo` property on input pieces is an app-flow concept, not a layout concept. Layout just provides the screen definitions that `goesTo` references.

---

## PACKAGE STRUCTURE

```
layout/
  grammar.yaml                  ← type vocabulary
  package.json                  ← @vict/layout, depends on @vict/engine
  tsconfig.json
  vitest.config.ts
  src/
    index.ts                    ← public exports
    types.ts                    ← Screen, LayoutContainer, LayoutArea, LayoutOverlay, etc.
    grammar.ts                  ← LayoutGrammar implements GrammarDefinition
    parser.ts                   ← parseLayoutBlueprint()
    renderer.ts                 ← Renderer, RenderableScreen, ResolvedTree
    layout-engine.ts            ← LayoutEngine (variants, collapse, tabs, overlays)
    validators.ts               ← structural + reference validation
    boot-factory.ts             ← createLayoutEntry()
  tests/
    parser.test.ts              ← YAML parsing: containers, areas, overlays, items
    validators.test.ts          ← validation: unique IDs, piece refs, overlay refs
    renderer.test.ts            ← buildScreens, resolveScreen, getScreenInputs
    layout-engine.test.ts       ← variant switching, collapse, tabs, overlays
    grammar.test.ts              ← GrammarDefinition contract: types, processNode passthrough
    boot-factory.test.ts        ← createLayoutEntry produces valid entry
```

---

## TYPE CHECKS

### Parser tests
- Parse a screen with root container + children
- Parse a screen with nested containers (row inside column)
- Parse a screen with variants
- Parse a screen with overlays
- Parse a screen with tabs in areas
- Parse a screen with legacy flat areas (backward compat)
- Parse all screen item types (output, heading, separator, variant-switcher, overlay-trigger)
- Reject a screen with no root and no areas

### Validator tests
- Reject duplicate screen IDs
- Reject duplicate overlay IDs within a screen
- Reject duplicate area names within a screen
- Reject container with variants but no children under variant keys
- Reject output reference to non-existent piece ID
- Reject overlay-trigger reference to non-existent overlay
- Accept valid blueprint with all references intact

### Renderer tests
- Build renderable screens from parsed screens
- Resolve variant switching — only active variant's children appear
- Resolve collapse — collapsed area renders as collapsed-strip
- Resolve tabs — tab-bar + active tab items
- Resolve overlays with open state
- Get screen inputs from layout items

### LayoutEngine tests
- Switch variant — active variant changes, listener fires
- Toggle overlay — open/close state toggles
- Toggle collapse — area collapses/expands
- Tab index — set and get
- Reset for screen — overlays cleared, collapse preserved

### Grammar tests
- Grammar ID is 'layout'
- Types are ['container', 'area', 'overlay']
- validConnections is empty
- processNode returns passthrough result with empty targets
- validateEdge always returns valid
- validateGraph performs structural checks

### Boot factory tests
- createLayoutEntry returns grammar + parsedBlueprint + screens
- parsedBlueprint has zero nodes and zero edges
- Screens are correctly parsed from YAML
- Cross-reference validation against app-flow pieces

---

## LAYER IMPACT

| Component | Change |
|-----------|--------|
| `@vict/engine` | **None.** Layout grammar uses the same interfaces. |
| `@vict/app-flow` | **None.** Layout references pieces by ID. No imports between packages. |
| `@vict/runtime` | **Growth.** `bootMulti()` must handle layout entries that contribute zero engine nodes but carry screen data. |
| `@vict/layout` | **New.** Grammar, parser, renderer, validators, layout engine, boot factory. |
| `@vict/gateway` | **Growth.** `inspect()` and `describe()` should include screen definitions. |
| Existing apps | **None.** Layout is additive. |

---

## COMPARISON TO AN EMBEDDED APPROACH

| Aspect | Embedded (layout in app-flow blueprint) | Layout Grammar (separate package) |
|--------|----------------------------------------|----------------------------------|
| Types live in | Hardcoded in app TypeScript | `grammar.yaml` + `types.ts` (declared) |
| Parsed by | Inline in app parser | Dedicated `parser.ts` in `@vict/layout` |
| Validated by | Inline `validate()` in parser | Dedicated `validators.ts` |
| Rendered by | `renderer.ts` in app engine | `renderer.ts` in `@vict/layout` |
| State managed by | `LayoutEngine` in app engine | `LayoutEngine` in `@vict/layout` |
| Self-describing | No | Yes — `describe()` returns types and structure |
| Reusable | No — tied to this app | Yes — any Vict app can use |
| Engine nodes | Screen data not in engine graph | Same — zero engine nodes |
| Piece references | Validated inline | Same pattern, in dedicated validator |
| `processNode` | N/A | Passthrough — no delivery behavior |

---

## WHAT'S NEXT

1. **Create `layout/` package structure** — package.json, tsconfig, vitest config
2. **Write `grammar.yaml`** — container, area, overlay types with properties
3. **Implement `types.ts`** — Screen, LayoutContainer, LayoutArea, LayoutOverlay, ScreenAreaItem, resolved/renderable types
4. **Implement `parser.ts`** — YAML to typed structure
5. **Implement `validators.ts`** — structural and reference checks
6. **Implement `grammar.ts`** — LayoutGrammar with passthrough processNode
7. **Implement `renderer.ts`** — builds renderable tree from parsed screens
8. **Implement `layout-engine.ts`** — interactive state management
9. **Implement `boot-factory.ts`** — createLayoutEntry
10. **Write tests** — parser, validators, renderer, layout-engine, grammar, boot-factory
11. **Wire into `bootMulti()`** — handle layout entries with screen data
12. **Build demo app** — layout.yaml + blueprint.yaml + app.yaml using both grammars