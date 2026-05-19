# Parser Build Plan

---

## CONTEXT

- Layer 1 engine: `../engine/` (built, 73 tests passing, unchanged)
- Reference parser: `../../05-ara-v6/src/lib/engine/parser.ts`

---

## REPO STRUCTURE

```
parser/
  src/
    parser.ts              ← parseGrammar, parseBlueprint, parseModule, mergeModules
    types.ts               ← ParsedGrammar, ParsedBlueprint, ParsedModule, etc.
    validators.ts          ← Structural validation (required fields, duplicates)
  tests/
    grammar-parse.test.ts
    blueprint-parse.test.ts
    module-parse.test.ts
    validators.test.ts
  package.json
  tsconfig.json
```

Depends on: `js-yaml`, `@ara/engine`

---

## BUILD ORDER

### Step 1: Types

```typescript
// Parsed grammar
interface ParsedGrammar {
  id: string;
  types: TypeDefinition[];
  effectTypes: EffectTypeDefinition[];
  validConnections: [string, string][];
}

// Parsed blueprint
interface ParsedBlueprint {
  engine: BlueprintDefinition;
  app: { name: string; description: string };
  grammarId: string;
  pieces: AppPiece[];
  flows: AppFlow[];
  effects: AppEffect[];
  modulePaths: string[];
}

// Parsed module
interface ParsedModule {
  engine: { nodes: NodeDefinition[]; edges: EdgeDefinition[] };
  pieces: AppPiece[];
  flows: AppFlow[];
}
```

**Tests:** Types compile.

---

### Step 2: Structural Validators

Validate required fields, duplicate IDs, reference existence.

```typescript
validatePieceStructure(piece: any): ValidationError[]
validateDuplicateIds(pieces: any[]): ValidationError[]
validateConnectionReferences(connections: any[], pieceIds: Set<string>): ValidationError[]
validateCompositionTypeMatch(pieces: any[]): ValidationError[]
```

**Tests:**
- Missing id/type/does → error
- Duplicate IDs → error
- Connection references non-existent piece → error
- Composition type mismatch → error
- Valid structure → no errors

---

### Step 3: parseBlueprint

Read blueprint YAML. Convert to ParsedBlueprint.

1. Parse YAML to raw object
2. Flatten pool (bins or flat array) → pieces
3. Map pieces to AppPiece[] and NodeDefinition[]
4. Map flows → AppFlow[] and EdgeDefinition[]
5. Map effects → AppEffect[]
6. Run structural validation
7. Return ParsedBlueprint

**Reference:** `parser.ts` → `parseBlueprint()`, `mapPiece()`, `legacyAreasToRoot()`

**Tests:**
- Parse simple blueprint
- Flat pool vs bin pool
- Pieces get all properties mapped
- Flows get connections mapped with scope
- Effects get mapped
- Module paths extracted
- Structural errors caught

---

### Step 4: parseModule

Read module YAML (partial blueprint). Same pool/flows structure, smaller scope.

**Reference:** `parser.ts` → `parseModule()`

**Tests:**
- Parse a module with pieces and flows
- Empty module
- Structural validation on modules

---

### Step 5: mergeModules

Merge root blueprint with modules. Check duplicate IDs across all sources.

**Reference:** `parser.ts` → `mergeModules()`

**Tests:**
- Merge one module
- Merge multiple modules
- Duplicate ID across modules → error
- Merged node/edge counts correct

---

### Step 6: parseGrammar

Read grammar YAML. Convert to ParsedGrammar.

1. Parse YAML to raw object
2. Extract type definitions
3. Build valid connections from type.connectsTo
4. Extract effect types

**Tests:**
- Parse the ara-app grammar
- All five types extracted
- Seven valid connections derived from connectsTo
- Effect types extracted with phases
- Invalid grammar YAML → error

---

### Step 7: Integration Test

Parse a grammar.yaml and a blueprint.yaml. Verify the output feeds correctly into the engine and grammar.

**Tests:**
- Parse grammar.yaml → ParsedGrammar
- Parse blueprint.yaml → ParsedBlueprint
- ParsedBlueprint.engine loads into Layer 1 engine successfully
- ParsedGrammar data registers with grammar processors

---

## DELIVERABLES

- `parser/` package with parseGrammar, parseBlueprint, parseModule, mergeModules
- Full test suite, all passing
- Integration test proving parser output feeds Layer 1 engine
- One dependency: js-yaml
