# CLI Grammar — Concept
## A basic terminal interface for Ara apps

---

## WHAT IT IS

A CLI grammar that makes any Ara app runnable in the terminal. Simple menus, prompts, and text output. Nothing fancy.

Two purposes:

1. **Test your app quickly** — write your app-flow YAML, boot it with the CLI grammar, try the flows, see the data. No UI needed.
2. **Agent interface** — same grammar, different I/O. An AI agent interacts with the app without a screen.

---

## WHY A GRAMMAR

Making CLI a grammar means it composes with app-flow the same way screen grammar will. The merge is the same. The engine is the same. When you're ready to build the real UI, you swap CLI for screen in app.yaml. The app-flow doesn't change.

---

## THE TYPES

Two types.

### `menu`

Shows numbered choices. Waits for selection. Goes to the chosen action.

### `action`

Asks the user questions. Sends the answers downstream through an edge to an app-flow input.

An action with no prompts is just a trigger — it fires with no input. Like "exit."

No display type. After an action runs, the CLI reads the relevant data stores and shows what changed.

---

## THE CLI BLUEPRINT

```yaml
cli:
  title: "💬 Messenger"

  pool:
    - id: main-menu
      type: menu
      does: Main menu
      items:
        - label: "Send a message"
          goes-to: send
        - label: "Exit"
          goes-to: exit

    - id: send
      type: action
      does: Send a message
      prompts:
        - ask: "Your message"
          field: text

    - id: exit
      type: action
      does: Exit

  connections:
    - from: main-menu
      to: send
      on: "1"
    - from: main-menu
      to: exit
      on: "2"
    - from: send
      to: msg-input          # ← crosses into app-flow

  shows:
    send: messages           # after "send", display "messages" store
```

The `send → msg-input` edge crosses grammars. The cross-connection `cli.action → app-flow.input` in app.yaml makes it legal.

---

## HOW IT RUNS

```
1. Print menu
   💬 Messenger
     1. Send a message
     2. Exit
   > 1

2. Prompt for input
   Your message: Hello

3. Engine delivers to msg-input (cross-grammar edge)
   → app-flow runs: msg-input → send-message → chat-display

4. Show results
   ━━━━━━━━━━━━━━━━━━━━━━━━
   Messages:
     • Hello (msg-1)
   ━━━━━━━━━━━━━━━━━━━━━━━━

5. Back to menu
```

---

## AGENT INTERFACE

Same grammar, different I/O adapter. Terminal reads stdin. Agent receives JSON. The processors don't change. The grammar doesn't know who's driving.

---

## WHAT DOESN'T CHANGE

- Engine — unchanged
- App-flow grammar — unchanged
- Handler files — unchanged
- Existing tests — all green

CLI grammar is a new package (`@ara/cli`). It merges with app-flow through the standard merge mechanism.
