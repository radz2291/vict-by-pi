# Layer 2 — The Grammar
## The Director's Creative Rules, Plugged Into the Studio

---

## WHAT THIS IS

Layer 1 built the studio. Sound stages, cable routes, power, loading dock. The studio knows nothing about movies.

Layer 2 is the **director moving into the studio.** The director brings creative rules:

- "In MY movies, we have five types of scenes: Action, Drama, Comedy, Documentary, and Montage."
- "An Action scene can only connect to a Drama or Montage. Never directly to Comedy."
- "When we shoot a Drama scene, here's what happens on set."
- "When something goes wrong on set, here's how we handle it."

The studio doesn't argue. The studio doesn't suggest alternatives. It just enforces whatever the director says.

This specific grammar — the one this document describes — is YOUR grammar. The one you designed for building apps. Five piece types. Seven connections. Function as the only hub. Every connection carries a payload.

But the same studio (Layer 1) could run a completely different grammar tomorrow. Swap the director, get a different kind of movie. Same building.

---

## WHY IT'S SEPARATE FROM LAYER 1

If the studio had opinions about what a "Drama scene" is, you couldn't make a comedy in it.

If the engine knew what a "Function" piece is, you couldn't build a different grammar for a different kind of project — a game engine grammar, an IoT pipeline grammar, a data workflow grammar.

Layer 2 IS the meaning. Layer 1 IS the machinery. Keep them separate and both become more powerful.

---

## THE FIVE PIECE TYPES

These are your five types of scenes. Every piece of logic in every app you build is exactly one of these. Nothing else exists.

### 1. Input — The Trigger

Something happens. A user taps a button. Types a message. Submits a form. Toggles a switch. The Input doesn't think. It just fires a signal: "this happened, here's the data."

Like an actor hitting their mark. The mark doesn't decide what happens next. It just triggers the scene.

### 2. Function — The Brain

This is where all thinking happens. Receives data, processes it, produces a result. A Function can be simple ("format this date") or composed ("send message" contains "validate → timestamp → save → push").

Like the director calling action, the crew executing their jobs in sequence, and the director calling cut. All the creative decisions live here.

### 3. Output — The Display

Receives data and presents it. That's it. Feed it data, it shows up on screen. List, grid, single item, chart, badge — the format is a property, not a different type.

Like the cinema screen. It doesn't decide what movie plays. It just displays whatever the projector sends it.

### 4. Data — The Memory

Stores and retrieves information. A local view of data. The app's memory. Data pieces are reactive — when they change, anything listening knows about it.

Like the script supervisor's notes. Everything that's happened, everything that's current, all tracked and available for anyone who needs to look it up.

### 5. External — The Gateway

Talks to the outside world. APIs, databases, third-party services. Anything beyond the app's boundaries. The External never acts on its own — always triggered by a Function.

Like the production assistant who runs errands. They don't decide what to fetch. The director tells them, they go, they come back with the result.

---

## THE SEVEN CONNECTIONS

The grammar's rules for what can connect to what. No exceptions.

```
Input      → Function      (user does something, triggers the brain)
Function   → Function      (chain brains together)
Function   → Output        (brain finishes, sends to display)
Function   → Data          (brain needs to save info)
Data       → Function      (brain needs to read info)
Function   → External      (brain talks to outside world)
External   → Function      (outside world responds)
```

Function is the only hub. Everything flows through it. No piece talks directly to another piece without going through a Function. This is not a preference. This is law.

**What's NOT allowed:**

- Input → Output (skipping the brain — never)
- Data → Output (data doesn't go straight to screen)
- External → Data (outside world doesn't touch your data directly)
- Input → Data or Input → External (inputs don't bypass the brain)
- Anything → Input (inputs fire, they're not targets)

---

## THE STRUCTURE ABOVE THE PIECES

Pieces and connections live inside containers that organize them:

### Pool

Every piece exists once in the pool. Defined once, used anywhere. Like a clip in the media pool — it lives in one place, but you can use it in any timeline.

### Bins

The pool is organized into bins — folders you create however you want. By feature, by type, by domain. The grammar doesn't enforce organization. You organize for your brain.

### Flows

A flow is one complete feature — a start-to-finish path through the app. Login is a flow. Send message is a flow. Open conversation is a flow.

Flows don't own pieces. They wire pool pieces together. Like a timeline doesn't own clips — it arranges them.

Flows coordinate through shared pool pieces. That's the bridge. No special cross-flow mechanism needed. The pool IS the coordination.

### Modules

When an app grows large, you split into modules — each module is one feature area with its own pieces and flows in its own file. An AI agent reads ONE module and builds ONE feature.

---

## THE BEHAVIORS

Rules about how pieces behave beyond their type.

### Composition

Any piece can contain other pieces of the same type. A Function can contain Functions. A Data can contain Data. From the outside, the composed piece looks and acts as one. Complexity goes deeper, never wider.

### Payloads

Every connection must carry a payload — information traveling from one piece to another. No empty wires. If you can't describe what travels through a connection, the connection is wrong.

### Branching

Functions can branch. A Function returns a branch name, and only connections matching that branch fire. Connections are dumb pipes — they don't think. The Function is the valve.

### Effects

Modifiers you drop onto any piece. They don't change what the piece IS — they change how it behaves. Stackable. Reusable.

The six core effects:
- **Auth** — only allows access if conditions are met
- **Loading** — shows loading state while piece runs
- **Error** — defines what happens on failure
- **Validation** — enforces rules on input data
- **Caching** — remembers result for a duration
- **Logging** — tracks when something happens

Effects run in order: validation and auth first (before execution), loading wraps execution, error catches failures, logging records what happened.

### Params

Pieces declare what they need. The flow provides it. Values can be literals or data references (read from live data stores at runtime). The resolution order:

1. Handler defaults
2. Piece-level params from the blueprint
3. Flow config (overrides per flow)
4. Runtime data references

### Write Intents

When a Function writes to Data, it declares its intent explicitly — replace all, delete, update, upsert, or append. No ambiguity about what a write does.

### Flow Scoping

Connections only fire within their originating flow. No contamination. Two exceptions: Data → Function connections are cross-flow by design (data changes should be heard everywhere), and subscription messages arrive asynchronously from outside.

---

## THE RELATIONSHIP

```
Layer 1 (Engine):     "I store nodes and edges. I deliver data. Tell me the rules."
Layer 2 (Grammar):    "Here are my five types. Here are my seven connections.
                       Here's what happens when data hits each type.
                       Here's how to validate a blueprint."
Layer 3 (App):        "Here's my blueprint — specific pieces wired in specific ways.
                       Here are my handlers — the code for each specific piece."
```

Layer 2 provides the vocabulary. Layer 3 writes the story. Layer 1 prints the book.

---

## WHAT LAYER 2 DOES NOT DO

- It does not render UI (that's the Screen layer — separate, comes later)
- It does not implement specific piece logic (that's Layer 3 handlers)
- It does not manage infrastructure (that's Layer 1)
- It does not know about any specific app (that's Layer 3)

Layer 2 defines what's possible. Layer 3 builds within those possibilities.
