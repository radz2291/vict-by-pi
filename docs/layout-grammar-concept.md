# Layout Grammar — Concept
## A spatial arrangement grammar for Vict apps

---

## WHAT IT IS

A grammar that declares how an app's output is arranged on screen — containers, areas, overlays, tabs, variants. The layout grammar doesn't process data. It doesn't transform payloads. It owns **where things go**, not **what happens**.

App-flow owns logic. Layout owns space.

---

## WHY A SEPARATE GRAMMAR

An earlier implementation embedded layout inside the app-flow blueprint as a `screens:` section, with a Renderer that reads it and a LayoutEngine that manages interactive state (variants, collapse, tabs, overlays). This works, but has limits that make it worth extracting into a grammar.

That works. But it has limits:

1. **Screen types are hardcoded in TypeScript.** Adding a new layout concept (bottom sheet, floating widget, modal stack, dock panel) means editing `types.ts`, `renderer.ts`, `layout-engine.ts`, and Svelte components simultaneously. No schema. No validation rules beyond structural checks. An AI agent can't query "what types of areas can I use?"

2. **Not reusable.** The next app that needs screens copies the types or depends on this app. Layout becomes an app concern instead of a framework vocabulary.

3. **No self-description.** There's no `describe()` for layout. An agent or tool can't discover what the layout system accepts.

But making layout a traditional Vict grammar — types connected by edges, processNode walking them — would be wrong. Layout is a **structural tree**, not a **data flow**. Panels don't transform payloads. Layouts don't carry data through edges. Forcing layout into the delivery loop adds complexity without benefit.

**The answer: a grammar that owns vocabulary, parsing, and validation — but renders as a parallel tree, not as engine nodes.**

A layout grammar provides:
- `grammar.yaml` — types, properties, constraints
- Parser — YAML to typed structure
- Validators — structure, references, constraints
- Self-description — agents can query types and rules
- Renderer — builds a renderable tree from parsed screens
- LayoutEngine — manages interactive state (variants, collapse, tabs, overlays)

It does NOT provide:
- Edge-based delivery between layout types
- processNode that transforms data
- Handlers or effects

---

## THE TYPES

Three layout primitives, one overlay type, two item types.

### `container`

A box that holds children in a direction. Can nest. Can switch between named variant sets.

| Property | Values | Description |
|----------|--------|-------------|
| `direction` | `row`, `column` | How children are arranged |
| `variants` | map of name → children | Named child sets — only one active at a time |
| `active` | string | Default variant name |
| `width` | number | Fixed width in pixels |
| `height` | number | Fixed height in pixels |
| `flex` | number | Flex grow value |
| `min` | number | Minimum size |
| `max` | number | Maximum size |
| `resizable` | `true`, `false` | User can resize |

**What it maps to:** A flex row or column in the rendered output. The root of every screen is a container. Variants map to dockview layouts or CSS-driven layout switches.

### `area`

A leaf region that holds content items. The content slot where app-flow outputs render.

| Property | Values | Description |
|----------|--------|-------------|
| `name` | string | Area identifier (used for collapse state, tab keys) |
| `items` | list | Content items — outputs, headings, separators, overlay triggers |
| `tabs` | list of `{label, items}` | Tab sets within the area |
| `scroll` | `true`, `false` | Whether the area scrolls |
| `sticky` | `top`, `bottom` | Pin to edge |
| `collapsible` | `true`, `false` | Can collapse to a thin strip |
| `resizable` | `true`, `false` | User can resize |
| `flex` | number | Flex grow value |
| `width` | number | Fixed width |
| `height` | number | Fixed height |
| `min` | number | Minimum size when collapsed |
| `max` | number | Maximum size when expanded |

**What it maps to:** A content panel. The header/controls/chat area in your app. Every item inside an area references an app-flow piece by ID.

### `overlay`

A floating layer on top of the screen. Sidebar rail, modal, bottom sheet.

| Property | Values | Description |
|----------|--------|-------------|
| `id` | string | Overlay identifier |
| `anchor` | `left`, `right`, `top`, `bottom`, `center` | Where it appears |
| `items` | list | Content items inside the overlay |
| `width` | number | Width |
| `height` | number | Height |
| `blocking` | `true`, `false` | Blocks interaction behind it |
| `trigger` | string | What opens this overlay |
| `scroll` | `true`, `false` | Whether overlay content scrolls |
| `label` | string | Display label |

**What it maps to:** A fixed-position panel that slides in. The activity rail, a settings modal, a notification drawer.

### Screen items (inside areas and overlays)

These are not grammar types — they're item types within areas. They reference app-flow pieces.

| Type | Description |
|------|-------------|
| `output` | Renders an app-flow output piece. References a piece by ID. |
| `heading` | Static text heading. |
| `separator` | Visual divider. |
| `variant-switcher` | Interactive control to switch between container variants. |
| `overlay-trigger` | Button/control that opens an overlay by ID. |

### Screen definition

A screen is a named arrangement — a root container plus optional overlays.

```yaml
screens:
  - id: chat
    does: "AI Chat Screen"
    root:
      direction: column
      children:
        - area: header
          height: 56
          sticky: top
          items:
            - type: output
              id: workspace-switcher
        - area: messages
          flex: 1
          scroll: true
          items:
            - type: output
              id: chat-messages
    overlays:
      - id: conversations
        anchor: left
        width: 320
        scroll: true
        label: "💬"
        items:
          - type: output
            id: session-browser
```

---

## HOW IT CONNECTS TO APP-FLOW

Layout areas reference app-flow pieces by ID. No cross-grammar edges. No delivery loop.

When the layout renderer encounters `{ type: output, id: chat-messages }`, it looks up the piece `chat-messages` in the piece pool and renders it. The connection is by reference, not by graph edge.

This works because:
- **Output pieces are always leaves** — they receive data but don't send it further
- **Input pieces are embedded inside output areas** via `contains-inputs` — they fire events via the runner, not through layout edges
- **Data stores are referenced by name** in output `source` properties

The layout grammar validates that every piece ID referenced in a screen actually exists in the pool. If a referenced piece doesn't exist, validation fails.

### Multi-grammar composition

In `app.yaml`:

```yaml
app:
  name: My App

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

cross-connections: []    # no cross-grammar edges needed
```

Layout and app-flow compose through shared piece IDs, not through engine edges. The runtime loads both grammars, both blueprints, merges them. The layout grammar's screens reference app-flow pieces by ID. App-flow's delivery loop runs independently.

---

## INTERACTIVE STATE

Layout has interactive state that the engine's delivery loop doesn't manage:

| State | What | Managed by |
|-------|------|------------|
| Variant switching | Which variant set is active in a container | LayoutEngine |
| Area collapse | Whether a collapsible area is collapsed | LayoutEngine |
| Tab selection | Which tab is active in a tabbed area | LayoutEngine |
| Overlay open/close | Whether an overlay is open | LayoutEngine |

The LayoutEngine is a separate module — it tracks variant, collapse, tab, and overlay state per screen. It emits change events that the page consumes for reactivity.

---

## RENDERING TARGET

The grammar produces a **renderable tree** — a framework-agnostic structure describing the layout. A Svelte adapter walks this tree and renders components. A dockview adapter maps containers/areas to Gridview/Dockview panels. A future terminal adapter could map areas to blessed boxes.

The renderable tree is:
```typescript
interface ResolvedTree {
  screenId: string;
  children: ResolvedNode[];      // ResolvedContainer | ResolvedArea
  overlays: ResolvedOverlay[];
  chromeItems: RenderableItem[]; // overlay triggers, etc.
}
```

Adapters consume `ResolvedTree`. The grammar doesn't know about Svelte, dockview, or the DOM.

---

## WHAT DOESN'T CHANGE

- Engine — unchanged. Layout doesn't use the delivery loop.
- App-flow grammar — unchanged. Layout references pieces by ID.
- Handler files — unchanged.
- Existing tests — all green.

Layout grammar is a new package (`@vict/layout`). It composes with app-flow through multi-runtime. No changes to any existing package.

---

## EXTRACTION PATH

Existing layout code becomes the foundation. The extraction path:

1. **Types** → `layout/src/types.ts` — `LayoutContainer`, `LayoutArea`, `LayoutOverlay`, `LayoutTab`, `ScreenAreaItem`
2. **Parser** → `layout/src/parser.ts` — dedicated layout blueprint parser
3. **Renderer** → `layout/src/renderer.ts` — `Renderer`, `RenderableScreen`, `ResolvedTree`
4. **LayoutEngine** → `layout/src/layout-engine.ts` — interactive state management
5. **Validators** → `layout/src/validators.ts` — structural and reference validation
6. **Grammar** → `layout/src/grammar.ts` — `LayoutGrammar` implements `GrammarDefinition` with passthrough `processNode`
7. **Boot factory** → `layout/src/boot-factory.ts` — parses layout YAML, builds grammar, returns entry for `bootMulti()`

The rendering adapter (Svelte components, dockview bridge, etc.) stays in the app. The grammar owns the vocabulary and tree, not the rendering.

---

## COMPARISON TO AN EMBEDDED APPROACH

| Aspect | Embedded (layout in app-flow blueprint) | Layout Grammar (separate package) |
|--------|----------------------------------------|----------------------------------|
| Screen types | Hardcoded in TypeScript | Declared in `grammar.yaml` |
| Validation | Inline in parser | Separate validators module |
| Self-description | No `describe()` for layout | Grammar supports `describe()` |
| Reusability | Tied to this app | Any Vict app can use |
| Rendering | Svelte page walks resolved tree | Same — grammar produces tree, adapter renders |
| Interactive state | LayoutEngine inside engine facade | LayoutEngine in grammar package |
| Piece references | By ID, validated in parser | Same pattern, validated by grammar |
| Delivery loop | Not involved for layout | Same — layout uses parallel tree |
| Package | `src/lib/engine/` (app) | `@vict/layout` (framework) |