#!/usr/bin/env node
/** CWL RFC-0047/0048: route.ai lowers to an ai.call WebIR node (tool max filled from mcp server). */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportCwlFileToWebirJson } from "./export-cwl-webir.mjs";

const src = `module m;
mcp server "orders" {
  tool a(p: string(max=20) required) -> json;
}
@route POST "/chat"
handler chat {
  effects: none;
  body message: string(max=20) required;
  ai model "bot" tools(a);
  return { ok: true };
}
`;
const p = join(mkdtempSync(join(tmpdir(), "cwl-ai-")), "routes.cwl");
writeFileSync(p, src);
const snap = await exportCwlFileToWebirJson(p);
const text = typeof snap === "string" ? snap : JSON.stringify(snap);
const raw = typeof snap === "string" ? JSON.parse(snap) : snap;
const nodes = JSON.stringify(raw);
const ok = nodes.includes('"ai.call"') && nodes.includes('"bot"') && /"tools":\[\{"name":"a"/.test(nodes);
console.log(JSON.stringify({ kind: "chrysalis.hub.cwl-ai-call-smoke", ok, aiCall: nodes.includes('"ai.call"'), len: text.length }));
if (!ok) { console.error(nodes.slice(0, 600)); process.exit(1); }
