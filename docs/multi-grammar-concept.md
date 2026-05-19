# Multi-Grammar Architecture — Concept
## One engine. Merged graph. Any combination of grammars.

---

## THE INSIGHT

Right now, `grammar.yaml` defines one vocabulary — input → function → output, plus data and external. That's the "app flow" grammar. It describes **what happens**.

But that's just one grammar. There could be others:

- **CLI grammar** — describes **how you interact in the terminal**. Menus, prompts, text output.
- **Screen grammar** — describes **where things are visually**. Areas, layout, direction, overlays.
- **Navigation grammar** — describes **how you move** between screens.
- Others we haven't imagined yet.

The app picks which grammars it uses. Each grammar is independent — its own types, its own rules, its own processors, its own YAML format. But when an app uses multiple grammars together, **they merge into one engine with one graph.**

No bridges. No cross-engine wiring. CLI nodes and app-flow nodes are connected by real edges. The engine walks them the same way it walks any edge.

---

## THE PRINCIPLE

```
Multiple grammars. One engine. One graph.
Each grammar is independent.
Grammars merge into one combined grammar.
Cross-grammar connections are real edges.
The engine doesn't know the graph was merged.
```

Grammars stay pure and reusable. Use CLI grammar with any app-flow. Use app-flow grammar without CLI. Swap CLI for screen grammar later. The grammar files never change — only the app's declaration of which ones it uses changes.

---

## HOW IT WORKS

### The app author's view

```yaml
# app.yaml
app:
  name: Messenger
  description: A chat application

grammars:
  - id: app-flow
    file: grammar.yaml
  - id: cli
    file: cli-grammar.yaml

blueprints:
  - grammar: app-flow
    file: app-flows.yaml
  - grammar: cli
    file: cli.yaml

cross-connections:
  - from: cli.action
    to: app-flow.input
```

The app author declares: these grammars, these blueprints, and these are the valid connections between them. The runtime merges everything into one graph.

### The merge

```
1. Parse all grammar YAMLs     → each produces GrammarData (types, rules)
2. Parse all blueprint YAMLs   → each produces nodes and edges
3. Check for type conflicts    → reject if two grammars define the same type
4. Merge types                 → combined type list
5. Merge connection rules      → internal rules from each grammar + cross-connections
6. Build combined GrammarDefinition:
   - processNode()     → dispatch to owning grammar's processor
   - validateEdge()    → internal edge? owning grammar validates.
                         cross-grammar? check cross-connections.
   - validateGraph()   → run each grammar's validator on its own nodes
7. Merge all nodes into one graph
8. Merge all edges into one graph
9. Boot one engine with the combined grammar and merged graph
```

One engine. One graph. One delivery loop.

### The type dispatch

The combined grammar is a **dispatcher**, not a new grammar. It doesn't have its own logic. It routes.

```
processNode(node):
  type = node.type
  grammar = typeOwnership.get(type)  // "action" → CLI grammar
  return grammar.processNode(node)
```

Each grammar processes its own types. The combined grammar just connects them.

### Cross-grammar edges

CLI's `send` action connects to app-flow's `msg-input` input. In the merged graph, that's a real edge. The engine walks it like any other edge.

The CLI blueprint declares the connection:

```yaml
connections:
  - from: send
    to: msg-input
    carries: user input
```

The merge validates it: `action → input` is listed in `cross-connections`. Allowed. The edge goes into the graph.

---

## INPUT STAGING

When multiple inputs feed one function (e.g., a text field and a send button), the grammar stages them:

- `kind: text` arrives → grammar stages the value. No downstream delivery.
- `kind: tap` arrives → grammar merges all staged inputs for that flow, delivers one combined payload.

```
User types "Hello"
  → chat-input injected → grammar stages { text: "Hello" }
  → no delivery. Text sits there.

User taps send
  → send-tap injected → grammar sees staged { text: "Hello" }
  → merges → { text: "Hello" }
  → delivers to build-message. One payload. One execution.
```

**`kind` drives behavior.** It's not just a label — it determines execution semantics. `tap` triggers, `text` stages, `select` stages. Each kind declares what it does.

---

## WHAT DOESN'T CHANGE

- **Layer 1 (engine)** — unchanged. One `GraphEngine`. Same code. Doesn't know the graph was merged.
- **Grammar contract (`GrammarDefinition`)** — unchanged. Same `validateEdge`, `processNode`, `validateGraph`.
- **Existing grammars** — unchanged. Each grammar stays self-contained.
- **Handler files** — unchanged. Pure functions receiving data, returning data.
- **The existing tests** — all stay green.

This is additive. The merge logic is new but isolated.

---

## GROWTH TRAJECTORY

**Now:** CLI grammar + app-flow grammar. Proven with messenger. Merged graph. One engine.

**Next:** Screen grammar replaces CLI grammar for visual apps. Same merge pattern. Different types, different processors. CLI stays available for testing and agent interaction.

**Later:** Navigation grammar. Screen transitions, history, deep links. Merges in alongside screen and app-flow.

**Eventually:** Visual editor. Drag pieces from any grammar palette, draw edges between them. The editor generates the blueprint YAML and cross-connections. Every grammar is a palette.

Each grammar is independent. Each one composes with the others through edges. No grammar needs to know about any other grammar. The app.yaml is the only place that knows what's being combined.
