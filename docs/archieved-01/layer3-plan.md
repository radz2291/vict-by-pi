# Layer 3 Plan — Demo App with Multi-Grammar Architecture
## Task List App: Proving the Three Layers + Screens

---

## GOAL

Build a working task list app that proves:
1. Layer 1 can run **multiple grammars** simultaneously
2. Layer 2 app grammar handles **logic** (input, function, data, output, external)
3. Layer 2 screen grammar handles **rendering** (screens, areas, DOM elements)
4. Layer 3 is just **YAML + handlers** — no custom glue code
5. The two grammars share data through a **shared data layer**
6. The dumb test passes — one engine, two grammars, one app

---

## WHAT'S CHANGING

### Layer 1: Grammar Slot Upgrade

Currently the grammar slot holds **one grammar.** It needs to hold **many.**

**Before:**
```
GrammarSlot
  register(grammar) → replaces previous
  processNode(node, payload) → calls the one grammar
```

**After:**
```
GrammarSlot
  register(grammar) → adds to a registry, keyed by grammar.id
  processNode(node, payload) → finds the right grammar by node type
```

**How the runtime knows which grammar to call:**
Each grammar declares its `types` (e.g. `['input', 'function', 'data', 'output', 'external']`). When the runtime hits a node, it looks at the node's type, finds which grammar owns that type, and calls that grammar's `processNode`.

```
Runtime: "Node 'task-input' has type 'input'."
Runtime: "Which grammar owns 'input'?"
GrammarSlot: "App grammar does."
Runtime: "App grammar, process this node."
```

```
Runtime: "Node 'main-screen' has type 'screen'."
Runtime: "Which grammar owns 'screen'?"
GrammarSlot: "Screen grammar does."
Runtime: "Screen grammar, process this node."
```

This is the dumb test passing for real. The runtime doesn't know or care what type it's processing. It just finds the right grammar.

### New: Screen Grammar Package

A new package — same level as `grammar/` — that handles rendering.

```
screen/                    ← Layer 2 (second grammar)
  src/
    types.ts               — screen-specific types
    screen-grammar.ts      — implements GrammarDefinition
    renderer.ts            — DOM rendering engine
    index.ts               — public API
  tests/
    screen-grammar.test.ts
    renderer.test.ts
  package.json
```

### Shared: Data Layer

Both grammars need to read the same data. The app grammar writes to it. The screen grammar reads from it to render.

The data layer becomes a **shared dependency.** It's created by the app (Layer 3) and passed to both grammars.

```
App Grammar   → writes to DataLayer
Screen Grammar → reads from DataLayer (subscribes to changes)
```

The data layer already exists in the grammar package. We extract it or share it. Cleanest path: the app grammar exports it, the screen grammar accepts it as a constructor parameter.

---

## THE DEMO STRUCTURE

```
demo/
  index.html              ← empty shell, one <div id="app">
  blueprint.yaml          ← pieces, flows, effects, screens
  bootstrap.js            ← wires engine + grammars (generic, not app-specific)
  handlers/
    add-task.ts           ← function handler
    validate-task.ts      ← function handler
    delete-task.ts        ← function handler
  package.json
```

### blueprint.yaml

```yaml
app:
  name: Task List Demo
  description: A simple task list to prove the three-layer architecture

fusion:
  pool:
    Core:
      - id: task-text
        type: input
        does: "Text field for typing a new task"
        kind: text
        field: text

      - id: add-btn
        type: input
        does: "Button to add the task"
        kind: tap

      - id: add-task
        type: function
        does: "Validate and save a new task"
        handler: add-task
        contains: [validate-task]

      - id: validate-task
        type: function
        does: "Check that task text is not empty"
        handler: validate-task

      - id: delete-btn
        type: input
        does: "Button to delete a task"
        kind: tap
        field: id

      - id: delete-task
        type: function
        does: "Remove a task by id"
        handler: delete-task

      - id: task-list
        type: data
        does: "All tasks"
        structure: "task items with id, text, done, createdAt"

      - id: task-output
        type: output
        does: "Display the task list"
        source: task-list
        format: list

    Effects:
      - on: add-task
        type: validation
        handler: validate-task
        rule: "Task text must not be empty"

  flows:
    - name: Add Task
      does: "User adds a new task"
      connections:
        - from: add-btn
          to: add-task
          carries: "{ text field value }"
        - from: add-task
          to: task-list
          carries: "{ new task object }"

    - name: Delete Task
      does: "User deletes a task"
      connections:
        - from: delete-btn
          to: delete-task
          carries: "{ task id }"
        - from: delete-task
          to: task-list
          carries: "{ delete intent }"

    - name: Display Tasks
      does: "Show the current task list"
      connections:
        - from: task-list
          to: task-output
          carries: "{ all tasks }"

screens:
  - id: main-screen
    does: "The task list view"
    areas:
      top:
        - type: heading
          text: My Tasks
      center:
        - type: output
          id: task-output
          item-tap: toggle-done
          item-actions: [delete-btn]
      bottom:
        - type: input
          id: task-text
        - type: input
          id: add-btn
```

### bootstrap.js

```js
import { GraphEngine } from '@ara/engine'
import { AppGrammar } from '@ara/grammar'
import { ScreenGrammar } from '@ara/screen'
import * as yaml from 'js-yaml'

// Handlers
import { addTask } from './handlers/add-task.js'
import { validateTask } from './handlers/validate-task.js'
import { deleteTask } from './handlers/delete-task.js'

async function boot() {
  // 1. Parse blueprint
  const response = await fetch('blueprint.yaml')
  const text = await response.text()
  const blueprint = yaml.load(text)

  // 2. Create engine
  const engine = new GraphEngine()

  // 3. Create app grammar + register handlers
  const appGrammar = new AppGrammar()
  appGrammar.handlerRegistry.register('add-task', addTask)
  appGrammar.handlerRegistry.register('validate-task', validateTask)
  appGrammar.handlerRegistry.register('delete-task', deleteTask)

  // 4. Create screen grammar, sharing the data layer
  const screenGrammar = new ScreenGrammar(appGrammar.dataLayer)

  // 5. Register both grammars
  engine.registerGrammar(appGrammar)
  engine.registerGrammar(screenGrammar)

  // 6. Load blueprint (converts YAML → BlueprintDefinition)
  const result = engine.load(translateBlueprint(blueprint))
  if (!result.success) {
    console.error('Blueprint errors:', result.errors)
    return
  }

  // 7. Load grammar-specific data
  appGrammar.loadBlueprint(blueprint, engine.getOutgoing.bind(engine))

  // 8. Render the screen
  screenGrammar.renderScreen('main-screen', document.getElementById('app'))

  // 9. Wire engine events to screen updates
  engine.onEvent((event) => {
    screenGrammar.handleEngineEvent(event)
  })
}

boot()
```

No app-specific DOM code. No manual querySelector. No manual event listeners. The screen grammar IS the rendering engine.

---

## BUILD ORDER

### Phase A: Upgrade Layer 1 — Multi-Grammar Support

| Step | What | Files |
|------|------|-------|
| A1 | Upgrade GrammarSlot to hold multiple grammars | `engine/src/grammar-slot.ts` |
| A2 | Add type-to-grammar lookup | `engine/src/grammar-slot.ts` |
| A3 | Update Runtime to route through multi-grammar slot | `engine/src/runtime.ts` |
| A4 | Update Engine facade API | `engine/src/engine.ts` |
| A5 | Update types if needed | `engine/src/types.ts` |
| A6 | Update existing tests | `engine/tests/grammar-slot.test.ts`, `engine/tests/runtime.test.ts` |
| A7 | Add multi-grammar integration test | `engine/tests/multi-grammar.test.ts` |

**Validation:** Existing tests still pass. New test proves two grammars can coexist.

### Phase B: Build Screen Grammar

| Step | What | Files |
|------|------|-------|
| B1 | Create package structure | `screen/package.json`, `tsconfig.json`, `vitest.config.ts` |
| B2 | Define screen types | `screen/src/types.ts` |
| B3 | Implement GrammarDefinition | `screen/src/screen-grammar.ts` |
| B4 | Implement DOM renderer | `screen/src/renderer.ts` |
| B5 | Implement event bridge | `screen/src/screen-grammar.ts` (handles engine events → DOM updates) |
| B6 | Public API | `screen/src/index.ts` |
| B7 | Tests | `screen/tests/` |

**Validation:** Screen grammar tests pass. Can render a screen definition to a DOM fragment.

### Phase C: Blueprint Translator

| Step | What | Files |
|------|------|-------|
| C1 | Build YAML → BlueprintDefinition translator | `demo/translator.js` |
| C2 | Handle both app and screen node types | Same file |

The engine loads `BlueprintDefinition` objects. YAML is a Layer 3 concern. The translator bridges them. This is the only "glue" — and it's generic, not app-specific.

### Phase D: Build the Demo

| Step | What | Files |
|------|------|-------|
| D1 | Write blueprint.yaml | `demo/blueprint.yaml` |
| D2 | Write handlers | `demo/handlers/add-task.ts`, `validate-task.ts`, `delete-task.ts` |
| D3 | Write index.html | `demo/index.html` |
| D4 | Write bootstrap.js | `demo/bootstrap.js` |
| D5 | Wire it all up with package.json | `demo/package.json` |

**Validation:** Open browser. Add a task. See it in the list. Delete it. Done disappears. Everything flows through the engine.

---

## SHARED DATA CONTRACT

The critical design decision: how do the two grammars share data?

```
App Grammar:
  - Owns: DataLayer
  - Writes: task-list, session data, etc.
  - Emits: data-written events through GrammarEvent

Screen Grammar:
  - Receives: DataLayer reference (constructor injection)
  - Reads: task-list, session data, etc.
  - Subscribes: to data store changes for reactive rendering

Contract:
  - DataLayer is owned by the app grammar
  - Screen grammar gets a read-only view + subscription ability
  - Both grammars use the same store IDs (defined in the blueprint)
```

No backdoors. No shared global state. The DataLayer reference is passed explicitly.

---

## WHAT THE SCREEN GRAMMAR PROCESSOR DOES

The screen grammar implements `GrammarDefinition`:

```typescript
class ScreenGrammar implements GrammarDefinition {
  id = 'screen-grammar'
  types = ['screen', 'screen-area', 'screen-input', 'screen-output', 'screen-heading']

  processNode(node, payload) {
    // screen nodes don't participate in the logic flow
    // they render and return no targets
    return { result: null, targets: [] }
  }

  validateEdge(edge, nodes) {
    // screens don't have edges in the logic graph
    return { valid: true, errors: [] }
  }

  validateGraph(nodes, edges) {
    return { valid: true, errors: [] }
  }

  processError(node, error) {
    return { action: 'stop' }
  }
}
```

The screen grammar's REAL work is in `renderScreen()` — not in `processNode()`. Screens aren't part of the data flow. They observe it. They render it. They capture user input and inject it back into the engine.

So the screen grammar has two modes:
1. **Graph mode** — implements GrammarDefinition. Screens register as nodes in the graph but don't participate in flow execution.
2. **Render mode** — `renderScreen()` creates DOM elements, wires events, subscribes to data changes.

---

## SUCCESS CRITERIA

The demo succeeds when:

1. ✅ You open `index.html` in a browser
2. ✅ You type "Buy milk" and click Add
3. ✅ "Buy milk" appears in the list
4. ✅ You click delete on "Buy milk"
5. ✅ It disappears from the list
6. ✅ You type nothing and click Add — nothing happens (validation)
7. ✅ The engine logs show the full flow: input → function → data → output
8. ✅ Both grammars are registered, both are active, engine doesn't care
9. ✅ No app-specific DOM code exists anywhere
10. ✅ The same engine could run a completely different pair of grammars without modification

---

## SCOPE BOUNDARIES

### What's in scope
- Multi-grammar slot in Layer 1
- Screen grammar as a real separate package
- Shared data layer contract
- DOM rendering for: headings, text inputs, buttons, lists
- One demo app: task list
- YAML blueprint format

### What's NOT in scope
- Components system
- Custom output formatting
- CSS styling or themes
- Layout directions (row/column)
- Variants, tabs, overlays
- External pieces (no API calls in the demo)
- Navigation (only one screen)
- Mobile rendering, CLI rendering, test rendering

Those come later. This proves the architecture. Everything else is growth.
