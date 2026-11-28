# Convert plan — AI attack surface (from CWL `ai-attack-surface-plan`)

**Status:** plan only, 2026-11-27. No code. Owner: Convert. Language contract lives in `chrysalis-cwl` (RFC 0046 draft; 0047 `ai` effect and 0048 MCP dialect not yet written). Convert consumes; it does not define the language.

## 1. MCP-server peel (needs RFC 0048)

Read an MCP server (tool list + JSON-RPC schemas) into CWL as one route per tool: method = tool name, parameters = declared shapes. Anything the peel cannot read becomes `hole <reason>;`, never a guessed shape. Output is plain CWL, so Secure's route allowlist covers MCP with no new enforcement code. Start from the existing peel pattern (OpenAPI/HAR adapters) rather than a new pipeline.

## 2. Emitted app matches its `.cwl` (needs RFC 0046 for value checks; route/auth parts can start now)

After emit, derive the surface of the generated app (routes, methods, auth/CSRF guards, field names) and diff it against the parsed `.cwl`. Fail on: route in app but not in `.cwl` (hidden route), declared `auth.require` missing on the app route, declared shape missing from the app's validation. This catches AI-written code that adds routes or drops auth. Reuse the WebIR `RouteOracleFootprint` / existing UT-spine compare instead of a second comparator. Gate it in the existing smoke chain.

## 3. Value shapes in emit (needs RFC 0046)

Emitters (`emit-hono`, `emit-fastify`, runtime) generate validation from `shape`; a shape a target cannot express emits `hole shape-<kind>;`. CWL owns the emit semantics; Convert pulls via `sync:convert`.

## Dependencies and order

Item 2 (routes/auth only) can start now. Items 1 and 3 wait on CWL RFC 0048 / 0046 landing. Do not touch the untracked files in this tree (`docs/CWL-HISTORY.md`, `fixtures/ci/ollama-desk-surface.json`).
