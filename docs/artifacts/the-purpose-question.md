# The Purpose Question

## When to use

At the start of any project. When you're deep in execution and something feels off. When you're about to commit to a plan that someone else wrote. When the conversation is about implementation details but nobody has stated why.

## The pattern

Before executing any plan, ask:

> **"What is this actually for? Not what does the spec say. What does it do for you?"**

The answer usually lives 2-3 levels deeper than the current conversation. Keep asking until the picture stops changing.

## How it works

**Level 1 — Surface answer.** "We need to rethink phases 15 and 16." This is a task description. Not a purpose.

**Level 2 — Feature answer.** "The framework needs to support creating new languages." This is closer — it describes a capability. But it doesn't say why.

**Level 3 — Real answer.** "I just want to say 'we do Supabase language' and have the agent figure it out. I don't want to think about it." This is the purpose. It defines the experience, the human's role, and what the system needs to deliver.

**Level 4 — Foundational answer.** "Vict is an agent-native development platform. The human steers. The agent executes. The framework provides tools." This is the principle that governs all future decisions.

## How to ask it

- "What were you doing right before this question came up?"
- "When you say X — do you actually mean X? What's the picture in your head?"
- "Walk me through it like you're describing a scene."
- "What does your instinct say?"
- "If this worked perfectly, what would you be doing differently?"

Don't accept the first answer. The real answer is always behind the stated one.

## The test

After you hear the answer, ask yourself: "Does this change what I was about to do?" If yes, you found the real requirement. If no, you're still on the surface. Ask again.

## Example from this project

| Level | What was said | What it meant |
|---|---|---|
| Surface | "Rethink phases 15 and 16" | Something about the plan feels wrong |
| Feature | "The framework needs language creation" | The capability gap is clear |
| Real | "I just say 'we do Supabase' and the agent does the rest" | The human experience is: steer, don't design |
| Foundational | "Agent-native development platform" | This principle now governs every decision |

Every subsequent decision — removing the master loop, separating guide from validation, the fundamental loop — traces back to the Level 4 answer.
