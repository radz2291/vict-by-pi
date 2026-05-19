# Layer 1 Specification
## The Graph Engine Platform

---

## PURPOSE

This document specifies Layer 1 — a dumb graph engine that provides infrastructure for any grammar (Layer 2) to plug into and run. Layer 1 has zero knowledge of any specific grammar's types, rules, or behavior. It provides six systems. Nothing more.

---

## THE SIX SYSTEMS

---

### 1. Node System

A node is the fundamental unit. It exists. It can be found. It holds properties. That's it.

#### Node Structure

```
Node:
  id: string           — unique identifier
  type: string         — defined by grammar, meaningless to engine
  properties: map      — key/value pairs, defined by grammar
  children: list       — node IDs, only if composed (see Composition System)
  parent: string|null  — node ID of containing node, null if root-level
```

#### Operations

| Operation | Description |
|-----------|-------------|
| create | Register a node with an ID, type, and properties |
| read | Retrieve a node by ID |
| update | Change a node's properties |
| delete | Remove a node and all its edges |
| list | Get all nodes, optionally filtered by type or parent |
| exists | Check if a node ID exists |

#### Rules

- IDs are unique across the entire graph. No duplicates. Enforced on create.
- The engine does not interpret `type`. It stores it. The grammar reads it.
- The engine does not interpret `properties`. It stores them. The grammar reads them.
- A node can have zero edges. A node with no connections is still a valid node.

---

### 2. Edge System

An edge connects two nodes. Something can travel through it. That's it.

#### Edge Structure

```
Edge:
  id: string           — unique identifier
  from: string         — source node ID
  to: string           — target node ID
  properties: map      — key/value pairs, defined by grammar
  scope: string|null   — defined by grammar, used for grouping (e.g. flow membership)
```

#### Operations

| Operation | Description |
|-----------|-------------|
| create | Register an edge with from, to, and properties |
| read | Retrieve an edge by ID |
| update | Change an edge's properties |
| delete | Remove an edge |
| list | Get all edges, optionally filtered by from, to, scope, or properties |
| outgoing | Get all edges leaving a node |
| incoming | Get all edges arriving at a node |

#### Rules

- `from` and `to` must reference existing node IDs. Enforced on create.
- The engine does not validate whether the connection is semantically legal. The grammar's validator does that.
- Multiple edges can exist between the same two nodes. Each is a unique edge.
- The engine does not interpret `properties`. It stores them.
- The engine does not interpret `scope`. It stores it. The grammar uses it for flow scoping.
- `scope` is a convenience filter — the engine can return edges filtered by scope. The grammar decides what scope means.

---

### 3. Composition System

A node can contain other nodes. This creates a sub-graph. From the outside, the parent node is one thing. Inside, it's a full graph with its own nodes and edges.

#### How It Works

- A node's `children` list holds the IDs of its child nodes.
- A child node's `parent` field references the containing node.
- Edges inside a composed node connect child nodes to each other. These are regular edges — the edge system doesn't distinguish between top-level and composed edges.
- Edges can cross composition boundaries. A node inside a composed node can connect to a node outside it, or to a sibling composed node's children. The grammar decides if this is allowed. The engine just stores it.

#### Operations

| Operation | Description |
|-----------|-------------|
| add-child | Add a node ID to a parent's children list, set child's parent |
| remove-child | Remove a node ID from a parent's children list, clear child's parent |
| get-children | Get all direct children of a node |
| get-parent | Get the parent node of a node |
| get-depth | Get how deep a node is nested (root = 0) |
| flatten | Get all descendants of a node (recursive) |

#### Rules

- A node cannot be its own child. No cycles in the parent-child tree.
- A node can only have one parent.
- Removing a parent does not remove children. Children become root-level. Their `parent` is set to null.
- Deleting a node removes it from its parent's children list if applicable.
- Composition is type-agnostic. The engine doesn't check if parent and child share the same type. The grammar enforces that rule if it wants to.

---

### 4. Grammar Slot

The grammar slot is how Layer 2 registers itself with the engine. The engine provides the interface. The grammar fills it.

#### Grammar Registration

```
Grammar:
  id: string                     — unique grammar identifier
  types: list<string>            — list of valid node types this grammar defines
  validate-graph: function       — receives the full graph, returns valid/invalid + reasons
  validate-edge: function        — receives a proposed edge, returns valid/invalid
  process-node: function         — receives a node + payload, returns result + next targets
  process-error: function        — receives an error, returns error handling decision
```

#### Operations

| Operation | Description |
|-----------|-------------|
| register | Register a grammar with the engine |
| unregister | Remove a grammar |
| get-grammar | Get the currently active grammar |
| validate-graph | Run the grammar's graph validator |
| validate-edge | Run the grammar's edge validator for a proposed edge |

#### Rules

- Only one grammar can be active at a time. Registering a new grammar replaces the previous one.
- The engine calls `validate-edge` before creating any edge. If the grammar rejects it, the edge is not created.
- The engine calls `validate-graph` after loading a full blueprint. If the grammar rejects it, the graph is not run.
- The engine calls `process-node` during runtime when data arrives at a node.
- The engine calls `process-error` during runtime when a node processing fails.
- The grammar slot is the ONLY place where Layer 2 touches Layer 1. All intelligence flows through this contract.

---

### 5. Loading System

The loading system reads a blueprint and builds the graph. It translates a declaration into live nodes and edges.

#### Blueprint Structure

```
Blueprint:
  grammar: string               — which grammar to load
  nodes: list<NodeDefinition>   — all nodes
  edges: list<EdgeDefinition>   — all edges
```

```
NodeDefinition:
  id: string
  type: string
  properties: map
  children: list<string>|null
```

```
EdgeDefinition:
  from: string
  to: string
  properties: map
  scope: string|null
```

#### Loading Process

1. Read the blueprint
2. Identify and register the grammar
3. Create all nodes (top-level first, then composed children)
4. Create all edges
5. Run the grammar's `validate-graph` on the complete graph
6. If valid → graph is ready to run
7. If invalid → return errors, do not run

#### Module Support

A blueprint can reference external module files. Each module contains its own nodes and edges.

```
Blueprint:
  grammar: string
  modules: list<string>         — file paths to module definitions
  nodes: list<NodeDefinition>   — root-level nodes
  edges: list<EdgeDefinition>   — root-level edges
```

Loading with modules:

1. Load the root blueprint
2. Load each module
3. Merge all nodes into one pool — enforce unique IDs across all modules
4. Merge all edges into one pool
5. Validate the merged graph

#### Rules

- Node IDs must be unique across the entire merged graph. Duplicate IDs across modules are a load error.
- Module files that don't exist are a load error.
- The loading system does not interpret nodes or edges. It builds them and hands them to the grammar for validation.

---

### 6. Runtime

The runtime is the execution loop. It moves data through the graph.

#### Execution Model

```
When data arrives at a node:
  1. Engine calls grammar.process-node(node, payload)
  2. Grammar returns: { result, targets }
     - result: the output payload
     - targets: list of { edgeId, payload } — which edges to fire and what to send
  3. For each target:
     - Engine delivers the payload to the target edge's destination node
     - Repeat from step 1
```

#### Execution Triggers

| Trigger | Description |
|---------|-------------|
| inject | External code injects a payload at a specific node. Starts a flow. |
| data-arrival | A node processing completes and delivers to the next node. Continues a flow. |
| external-event | An asynchronous event arrives (e.g. websocket message). Injected at the relevant node. |

#### Error Handling

```
When process-node throws an error:
  1. Engine calls grammar.process-error(node, error)
  2. Grammar returns: { action, targets }
     - action: "stop" | "retry" | "skip"
     - targets: optional list of { edgeId, payload } — for routing error state
  3. Engine follows the grammar's decision
```

#### Execution Rules

- The runtime is synchronous within a single flow. A node finishes before the next one starts.
- If multiple edges leave a node, they all receive their payloads. The grammar's process-node decides what goes where.
- The runtime does not interpret payloads. It delivers them.
- The runtime does not decide routing. The grammar's process-node returns the targets.
- The runtime does not time out. Timeout behavior is the grammar's responsibility.
- The runtime can be paused and resumed. State is held in the graph.

---

## SYSTEM INTERACTIONS

```
Loading System
  → creates nodes via Node System
  → creates edges via Edge System
  → validates via Grammar Slot
  → hands off to Runtime

Grammar Slot
  → validates edges before Edge System creates them
  → validates full graph after Loading System builds it
  → processes nodes when Runtime hits them

Runtime
  → reads nodes via Node System
  → reads edges via Edge System
  → resolves composition via Composition System
  → processes via Grammar Slot

Node System, Edge System, Composition System
  → standalone. Don't call each other. Pure data.
```

---

## WHAT LAYER 1 DOES NOT DO

- Does not define node types
- Does not define valid connections
- Does not process business logic
- Does not render UI
- Does not manage state beyond the graph
- Does not handle network requests
- Does not know what a "Function" or "Data" or "External" is
- Does not know what a "payload" contains
- Does not know what a "flow" is — it only knows scope as a label

All meaning, all behavior, all intelligence lives in Layer 2.

---

## THE DUMB TEST

If you can swap the grammar from a six-type app grammar to a ten-type IoT grammar to a four-type game grammar — and Layer 1 doesn't change — it passes.

If Layer 1 needs modification, it has opinions it shouldn't have. Find them. Remove them.
