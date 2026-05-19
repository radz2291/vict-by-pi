# Layer 1 — The Studio
## The Platform That Makes Everything Possible

---

## WHAT THIS IS

Layer 1 is the studio building. It provides the sound stages, the cable routes, the power, the loading dock. It makes movies possible. It does not make movies.

A grammar (Layer 2) moves into the studio, sets up its equipment, and starts working. The studio doesn't care what kind of movie is being made. It just keeps the lights on and the power flowing.

Build this once. Use it for every app. Every grammar. Every project.

---

## WHY IT EXISTS

Without the studio, every grammar builds its own building from scratch. That's wasteful and every building is different.

With the studio, you design a grammar, plug it in, and start working. The studio already has the infrastructure. You just bring the meaning.

---

## THE SIX SYSTEMS

### 1. Node System — The Sound Stage

Every piece of work lives in a sound stage. A stage has an ID so you can find it. It has properties — whatever the grammar wants to store there. The studio doesn't read the properties or understand them. It just keeps them safe.

A stage is empty until a grammar fills it with meaning. The studio says "here's your stage." The grammar says "this is where we do Function work." The studio says "don't care, it's yours."

### 2. Edge System — The Cable Route

Stages connect to other stages through cable routes. A cable goes from one stage to another. Something travels through the cable. The studio lays the cables. The grammar decides which cables are allowed and what travels through them.

The studio doesn't validate cables. It doesn't check if the connection makes sense. It just stores the route and moves things through it when told to.

### 3. Composition System — The Set Inside a Set

A sound stage can contain other sound stages. You walk into a stage and there's a whole world inside — smaller stages, connected by their own cables. And those smaller stages can contain even smaller stages. As deep as you need.

From the outside, it looks like one stage. You open it up, there's a whole production inside.

The studio treats every level the same. A stage containing stages works the same as a standalone stage. Same rules. Same cables. Same everything.

### 4. Grammar Slot — The Check-In Desk

When a grammar arrives at the studio, it checks in. It says:

- "Here are the types of work I do."
- "Here are my rules for what can connect to what."
- "Here's my processor — the thing that handles work when it arrives at a stage."
- "Here's my validator — the thing that checks if a setup is legal."

The studio provides the desk. The grammar fills in the paperwork. Once checked in, the studio treats the grammar as the authority. If the grammar says "this connection is illegal," the studio rejects it. The studio doesn't have opinions. It enforces the grammar's opinions.

### 5. Loading System — The Loading Dock

Blueprints arrive at the loading dock. A blueprint describes a whole production — all the stages, all the cables, all the groupings. The loading dock reads the blueprint and builds the graph. Stages get created. Cables get laid. Everything gets indexed and ready.

The loading dock doesn't understand what it's loading. It just reads the structure and builds it. If the blueprint says "500 stages, 800 cables," the loading dock builds 500 stages and 800 cables. No questions asked.

### 6. Runtime — The Power

Power flows through the studio. When a production is running, data moves through the cables from stage to stage. The power system does exactly one thing:

**Deliver.**

Data arrives at a stage. The grammar's processor handles it. The processor says "here's the result, and here's where it goes next." The power system delivers it. Then the same thing happens at the next stage. And the next. Looping until the production is done.

The power system doesn't think. It doesn't decide. It delivers. That's all.

---

## WHAT THE STUDIO DOES NOT DO

- It does not know what a "Function" is
- It does not know what a "Screen" is
- It does not know what "valid" means
- It does not know what a "payload" is
- It does not process logic
- It does not make decisions

All of that lives in Layer 2. The studio makes none of the creative decisions. It provides the infrastructure that lets creative decisions become real.

---

## THE RELATIONSHIP

```
Layer 1 (Studio):     "I provide the building."
Layer 2 (Grammar):    "I provide the meaning."
Layer 3 (App):        "I am the production running inside."
```

Layer 1 doesn't change when Layer 2 changes. Layer 2 doesn't change when Layer 3 changes. Each layer is independent. They communicate through contracts — the Grammar Slot is the contract between 1 and 2. The Blueprint is the contract between 2 and 3.

---

## THE TEST

How do you know Layer 1 is truly dumb?

Replace the grammar. Swap your six-piece grammar for something completely different — ten types, different rules, different connections. Layer 1 should not change. Not one line. If it does, it has opinions it shouldn't have.

That's the test. Pass it, and you've built a real studio.
