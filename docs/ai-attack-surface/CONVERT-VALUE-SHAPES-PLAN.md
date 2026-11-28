# Convert: consuming CWL value shapes (plan, docs only)

**Status:** plan, 2026-11-27. No code. Ask id `ai-attack-surface-plan-convert`.
**Upstream:** CWL RFC 0046 (draft). Parse/print exist in `chrysalis-cwl/packages/cwl/lib` (`parseValueShape` / `printValueShape`). WebIR `requestField.shape` and enforcement are not landed there yet.
**Rules inherited:** shapes are declared, never inferred from traffic. A shape a target cannot express becomes `hole shape-<kind>;`, never a silent drop. CWL language logic is edited in `chrysalis-cwl` first; Convert only consumes.

## 1. Where shapes travel through Convert

Today a request field is a WebIR `requestField` node built in `packages/ingest/src/convert.ts` (~L1953-2006, one site per PHP source: `$_GET`, `$_POST`, `$_SERVER`...). `packages/rewrite/src/passes/boundary-zod.ts` consolidates those reads into `parseZodBodyFieldRaw`, a dependency-free helper in `emit-hono` / `emit-fastify` `runtime-files.ts`. CWL is produced by `packages/cli/src/cwl-projection.ts` (`renderCwlFromModule`).

Plan, in order (each step is its own slice):

1. **Carry.** Once CWL adds `shape?` to WebIR `requestField`, Convert's WebIR type must accept it (it is a CWL-owned type; sync, do not fork). No Convert code invents shapes. Origin-derived shapes only (below).
2. **Source of shapes.** Two declared sources, both explicit:
   - A `.cwl` input that already has shaped bindings (CWL to emit path). Shape is copied verbatim.
   - Origin evidence that is a *declaration*, not traffic: PHP `filter_var` flags, `FILTER_VALIDATE_INT` with `min_range`/`max_range`, `in_array($x, [...], true)` guards, Laravel `$request->validate([...])` / FormRequest rules (`required|string|max:80|in:a,b`). Lift to `shape` only where the mapping is exact; otherwise leave the field unshaped. Do **not** reuse archaeology's trace-observed enums (`MAX_TRACE_STRING_ENUM_DISTINCT`, `TRACE_LITERAL_UNION_PROVENANCE_PREFIX`) as shapes: those are learned from traffic and break the declared-only rule.
3. **Project to CWL.** `renderCwlFromModule` prints `shape` through CWL's `printValueShape` (import from the pillar, no reimplementation).
4. **Emit validation.** `boundary-zod` and the Hono/Fastify runtime helper gain a shape check that runs before the handler body, returning 400 with a `shape-violation` code. Keep it dependency-free like the existing helper. Provenance records the shape's source (CWL binding or origin rule).
5. **Hole on unsupported.** Per-target emitter reports `hole shape-<kind>;` (reuse the hole registry, `legacy:<reason>` style per AGENTS.md section 4).

## 2. Per-target expressibility

Targets are the emit packages that exist today (`emit-hono`, `emit-fastify`, both TypeScript) plus the CWL-native path. Others are listed so the hole is decided now, not ad hoc.

| Shape part | emit-hono / emit-fastify (TS) | CWL print | Other emit targets (none yet) |
| --- | --- | --- | --- |
| `string` + `max`/`min` (length) | expressible (length check) | yes | hole `shape-length` until a target exists |
| `int` + `min`/`max` (value) | expressible (`Number.isInteger` + range) | yes | hole `shape-range` |
| `bool` | expressible (`"true"/"false"/"1"/"0"` only) | yes | hole `shape-bool` |
| `enum(...)` | expressible (set membership) | yes | hole `shape-enum` |
| `required` | expressible (missing -> 400) | yes | hole `shape-required` |
| `pattern` | expressible with `RegExp`; must be anchored and checked for catastrophic backtracking (length cap first, or reject patterns outside a safe subset) | yes | hole `shape-pattern` |
| default (`= 1`) | already modelled as default today; unchanged | yes | n/a |

Specific holes to emit, never drop:
- Pattern uses a feature outside the safe subset (lookbehind, backrefs, nested quantifiers) -> `hole shape-pattern;`.
- Origin rule has no exact shape equivalent (e.g. Laravel `email`, `exists:table`, `confirmed`, cross-field) -> field stays unshaped and a `legacy:validation-rule-<name>` hole is recorded, not an approximated shape.
- Field read from a non-request source (`$_SERVER`, session) -> no shape; shapes apply to request fields only.
- Nested/array fields (`items[]`) -> out of RFC scope; hole `shape-nested`.

## 3. Test and fixture plan

- Unit (`packages/ingest`): one fixture per origin rule lifted (`filter_var` int range, `in_array` enum, Laravel `validate` string/max/in) with golden WebIR snapshot including `shape` and provenance.
- Negative fixtures: unsupported Laravel rule, unsafe regex, nested field. Each asserts the exact hole name and that no shape was emitted.
- Round trip: `.cwl` with shaped bindings -> WebIR -> `renderCwlFromModule` -> same text (compare to CWL gold `41-value-shapes`).
- Emit trace tests (AGENTS.md section 3.6): Hono and Fastify apps, request inside shape -> 200 with same trace as before; each violation kind (length, range, enum, required, pattern) -> 400 `shape-violation`; unshaped fields behave exactly as today (regression guard).
- Oracle: confirm origin PHP agrees with the emitted rejection for lifted rules (verify package), so Convert never rejects what origin accepted. A mismatch is a hole, not a shipped shape.
- Cross-pillar: one smoke that the emitted route's declared shape matches what Secure's `HX-VALUE-DRIFT` (`candidate/secure-value-drift`, commit 909a27f) would enforce, using a shared `.cwl` fixture. Nothing copies CWL shapes onto DNA routes yet; that handoff is Secure/CWL-owned and listed as a question.

## 4. Open questions for CWL

1. When does WebIR `requestField.shape` land, and is the TS type exported from a package Convert can depend on (no circular dep) or does Convert mirror it?
2. Canonical `shape-violation` response: status code and body (400 vs 422, error code string), so emitters and Helix agree.
3. Pattern dialect: JS RegExp, PCRE, or a declared safe subset? Is there a CWL-side validator for it (needed for the backtracking rule)?
4. `int` coercion: are `"007"`, `"+5"`, `" 5"` valid? `bool`: exact accepted literals?
5. `min`/`max` on `string` is length in UTF-16 units, code points, or bytes? Targets differ.
6. May Convert lift origin validation rules (`filter_var`, Laravel `validate`) into shapes, or must a human/author declare them? Does lifting count as "declared" under D3?
7. Does a shape on a `query`/`body` binding with a default (`= 1`) validate the default too?
8. Hole naming: is `shape-<kind>` keyed by constraint (`length`, `range`, `pattern`...) or by type kind (`string`, `int`...)? RFC says `<kind>`; table above assumes constraint.

## Not covered here

MCP-server peel, RFC 0047 `ai` effect, emitted-app-matches-.cwl check (separate asks under the same intake).
