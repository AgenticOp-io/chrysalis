# CWL history: where it started, how we got here, what it means

Compiled 2026-11-17 from git history of `chrysalis-convert` (1022 commits), `chrysalis-cwl` (479), `chrysalis-security`, `AgenticOps/docs` and `platforms/`. Nothing was executed; "closed" and "green" claims are the repos' own. Items marked (unverified) could not be confirmed.

## 1. The short version

CWL did not start as a language. It started as a PHP-to-TypeScript converter (2026-04-22) whose core idea was an intermediate representation, WebIR, with oracle-verified emit. Five weeks later (2026-05-26) a text form of WebIR, CWL, was added so the hub would not need one converter per language pair. It grew inside Convert for ten weeks, was split into its own pillar on 2026-08-03, and is now a versioned language (1.0.88, RFC-0001 to RFC-0045, 97 golds) that Convert and the Helix firewall both consume.

## 2. Precursors (before CWL)

| Date | Commit | What |
|---|---|---|
| 2025-09-28 | `daf4cdfa` (products/wisptools) | "LTE PCI Conflict Mapper": SvelteKit + ArcGIS + Gemini + Firebase. Ancestor of the WISP proof of concept (lineage inferred, not stated in a doc). |
| 2026-04-22 | `95c99c3c` | First Chrysalis commit: "M1 vertical slice (ingest + emit-hono)". README: a web framework you grow inside a legacy PHP app until it consumes it. Three legs, the first being WebIR (typed, effect-aware IR). `DESIGN.md` still says the root is `PHP_converter/`, to be renamed. Holes were in the design from this commit. |
| 2026-04-22 | `1ef30035`, `802b184a`, `d80f7086` | Oracle (PHP trace corpus, D6/D7), archaeology (DDL + corpus to typed models), runtime-chimera proxy; M1 complete. |
| 2026-04-22/23 | `463cb51e`..`0e8dd6f1`, `371d4bab`, `ea02c03a`, `738eb6b9` | Rewrite engine (D15-D20), WebIR handler effects (D30), oracle footprint (D39/D40), Fastify emitter. |
| 2026-04-27 | `9742c7cd` (D185) | Shared auth hole tagging. |
| 2026-04-27..30 | `7ca5352d`, `74cd137e`, `c0d6e645` | Corpus merge, `mergeWebIrModules`, structural dedupe (D247). |
| 2026-05-06/07 | D291, D292, `66389d5c` | Root renamed to `chrysalis/`; outbound identity becomes AgenticOp. |
| 2026-05-12 | `8222100f` | Python and Go shims (D295). |
| 2026-05-14..19 | `bad413a9`, `0070d55c`, `1c120a19`, `a64c0446` | First WPTP work (WebIR bundle export, OpenAPI to Hono), Translation Hub front page. |

The precursor thread: PHP converter, then WebIR as the neutral meeting point, then multi-language ingest and emit, then the hub. WebIR is the true ancestor of CWL; CWL was specified as 1:1 with it.

## 3. CWL appears (2026-05-26 to 2026-06)

- **2026-05-26, `0254a370`**, "hub: G32 CWL and cross-language synthesis (575-pair map)". Introduces "Chrysalis Web Language" with direct WebIR ingest, round-trip emit and a gold verify. Added `docs/CWL.md`, `cwl-parser.mjs`, `cwl-ingest.mjs`, `emit-cwl-from-hub.mjs`, `fixtures/hub-cwl/routes.cwl`. Motive: one hub language instead of a converter per pair across 23x26 directed language pairs. No earlier file with a CWL-like name was found; whether the idea existed under another name is (unverified).
- **RFC-0001 to RFC-0016** over 2026-05-26 to 06-01: modules and middleware, path and query params, request context, body/status/auth/content type, multi-file modules, full-stack pages, layouts, components, page load, HTML interpolation, probes, form actions.
- **2026-05-29:** `3e1bfd00` adds `runtime-cwl` (CWL becomes executable); `af2de772` OpenAPI/HAR to CWL; `d40930c4` project-to-CWL export.
- **2026-06-16, D6260:** the "CWL universal web language program": CWL replaces the web application language as verified source, not infra or vendor layers.
- **2026-06-18/19:** `84a1d531`, `c74680c9`: CWL language v1 close (G6750) and POC governance (D6205).
- **2026-06-23:** RFC-0017 to 0020 (native UI, components, effects middleware).
- **2026-07-05/06:** `emit-runtime-cwl`, `runtime-cwl-browser`, `runtime-cwl-worker`. `renderCwlFromModule` first appears at `97d97a5b`.

## 4. The pivot to Universal Translator (June to July)

- **2026-06-29, `b1605653`:** first Intelligence Shorthand commit (IS-T3/T4/T5 exports from verify-gated reports; CPU only).
- **2026-07-14, `6b7dcef7` / D6438:** `UNIVERSAL-TRANSLATOR-CANON.md`. Chrysalis is the AI-assisted Universal Translator: lift a site into WebIR then CWL, with LLM/IS proposing and oracle + verify disposing. WISP Module_Manager is demoted to proof-of-concept evidence.
- **2026-07-16:** D6447 (no demo-only code, `d6409a00`), D6448 (complete conversion, close holes during convert, `666b7988`), WISP fidelity work (`13f1db32`). D6442 (translate only) has no dedicated commit; it first appears in `13f1db32`.
- **2026-07-20:** `UNIVERSAL-CONVERSION-METHOD.md`: inventory first, per-language adapters.
- **2026-07-24 on:** D6448-ST rollout, with a changelog run of per-language "first cwl-api closed" entries (PHP, Express, TS, Python, Go, C#, Java, Kotlin, Scala, Swift, Rust, C++, Vue, Elixir, Dart, Koa, Nest). COBOL is held at 61/61 with no claim. RFC-0021 (`c80ccac8`) lands 07-24.

Why it happened: the WISP-hosted hub had a demo site with a broken login (Cursor session, 2026-07-07). The laws forbid facades. The docs do not name this as the sole cause.

## 5. Three pillars (2026-08-03 onward)

- **2026-08-03:** `f348340` (CWL "Initial CWL language pillar"), `6779088` (Secure "Initial Helix DNA firewall"), `b3abc20` (umbrella docs lock the pillars), Convert `a06b966b`. Stated reason: let the language mature without being trapped inside Convert or Secure deadlines.
- CWL repo history is imported, so its first-add dates read 08-03 or 08-09; the true origin dates are the Convert ones above.
- **Primary-holder rule:** CWL owns language semantics; Convert owns ingest and emit peels; Secure owns DNA seed, compare and enforce. Convert and Secure pin `@chrysalis/cwl` by `file:` path (`4564d46`, `55a2c3d`).
- **Helix bridge:** RFC-0022 DNA surface bridge (08-04), UT-to-Helix spine smoke (`a523692`), deploy profiles RFC-0023 (08-07). Optional for traffic protection, required for the cutover default.
- **2026-08-04 to 08-09:** versions 0.1.2 to 1.0.0 to 1.0.17. LSP in 0.1.10; "DNA of the web" reframing (`6389291`); 1.0.0 packable on GitHub Packages (`1d7bf41`); WebIR re-homed into the CWL repo (`998cccb`, Convert `05e744d9`).
- **2026-08-09/10:** git-backed pillar-sync bus (`e9eb29a`), the cross-chat coordination channel.
- **Aug to Oct:** RFC-0023 to 0045 (islands, streams, credential effects, DNA identity, asset integrity, proof units). Tip `9da70d3` (2026-10-10) at 1.0.88; Phase 1.x invent queue closed (`9b7231c`).
- **2026-09-03:** pillars public on GitHub. **2026-11-03:** seven WPTP packages merged into one repo (`0cec729`). **2026-11-17:** Go binary trace recorder (`7d0f12dc`), the first behaviour-recording step for compiled binaries.

## 6. Where we are

- Language 1.0.88; runtime and WebIR packages 2.0.2; registry name `@agenticop-io/cwl` (GitHub Packages only).
- Standing goal: "replace any web page", driven by residuals. Named residuals stay holes: Nest DI, LiveView, Flutter, middleware onion, raw SQL, undeclared WebSocket, tracking cookie, open redirect.
- Convert's `cwl-parser.mjs` and `cwl-print.mjs` are plain copies, not junctions; drift vs the CWL tree is (unverified).

## 7. What it means for the future

1. **CWL is the durable asset.** It is the readable, verified middle of every conversion and the contract Helix checks traffic against. Its value grows only if it stays the single source of truth; copy drift in Convert works against that.
2. **Holes are the product's honesty.** The roadmap is residual-driven, not volume-driven. New RFCs need a real page gap and a gold.
3. **Beyond HTTP.** The Go trace recorder and its `--exec` mode (uncommitted at time of writing) extend behaviour capture to binaries and batch programs. COBOL source ingest (routes, copybooks, record layouts) does not exist yet and is the main gap for a "complete conversion suite".
4. **The hit-rate gate is thin.** Roughly 1 live hub-convert verify job against 77 seeds (as of the 2026-07-10 session, not rechecked). The queue calls for 50 real jobs.
5. **Secure is not yet at enforce.** Shadow soak, SIEM and Kubernetes recipes remain; a layer-2 bridge is only a spike.

## 8. Risks and open questions

- Origin intent is thin: the Cursor transcripts for 2026-04-24, 05-04 and 05-25 are not exported. The first commit is the best proxy.
- Date conflict between workers: one reported `STRATEGIC-PLAN.md` locked 2026-05-26; the canon is dated 07-14 (git) and 07-20 (doc header). Treat decision dates as approximate.
- Version skew: `file:` pins need sibling checkouts; the registry pin flip is not done.
- WISP leakage: `STRATEGIC-PLAN.md` calls WISP POC-only, yet `AGENTS.md` laws still require the WISP origin compare.
- Two "WebIR" names: `wptp-ir` (older WPTP IR) and `@chrysalis/webir`; their relationship is undocumented.
- Unresolved: when and why the directory became `chrysalis-convert` (D291 renamed the root to `chrysalis/`), and what WPTP stands for.
- Public site copy shows older versions, the Firebase deploy is blocked on reauth, and there is no Marketplace listing for the VS Code extension.
