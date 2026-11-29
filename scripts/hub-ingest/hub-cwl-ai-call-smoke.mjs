#!/usr/bin/env node
/** RFC 0047/0048 lift: gold 42/44 `ai` and `mcp server` lower to WebIR `ai.call` + MCP routes. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { liftCwlFileToWebir } from "./cwl-ingest.mjs";
import { loadWebir } from "./shared.mjs";

export const CWL_AI_CALL_SMOKE_KIND = "chrysalis.hub.cwl-ai-call-smoke";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const GOLD = join(process.env.CHRYSALIS_CWL_ROOT ?? resolve(ROOT, "../chrysalis-cwl"), "fixtures/language-gold");

async function lift(dir) {
  const webir = await loadWebir();
  const builder = new webir.ModuleBuilder({ sourceApp: "hub-cwl-ai-call" });
  const wr = webir.webRequest.builders(builder);
  const source = readFileSync(join(GOLD, dir, "routes.cwl"), "utf8");
  const res = liftCwlFileToWebir({ webir, builder, wr, source, file: "routes.cwl", language: "cwl" });
  const snap = webir.moduleToGoldenSnapshot(builder.finish());
  const j = typeof snap === "string" ? JSON.parse(snap) : snap;
  return { res, nodes: Array.isArray(j.nodes) ? j.nodes : Object.values(j.nodes ?? {}) };
}

export async function runCwlAiCallSmoke() {
  const checks = [];
  const ok = (id, pass, detail) => checks.push({ id, ok: Boolean(pass), detail });
  const ai = existsSync(join(GOLD, "42-ai-effect")) && (await lift("42-ai-effect"));
  ok("gold-42", ai);
  if (ai) {
    const calls = ai.nodes.filter((n) => n.op === "ai.call");
    ok("ai-call-count", calls.length === 1, String(calls.length));
    const a = calls[0]?.attrs ?? {};
    ok("ai-model", a.model === "support-bot");
    ok("ai-untrusted", JSON.stringify(a.untrusted) === '["message"]');
    ok("ai-tools-max", JSON.stringify(a.tools) === '[{"name":"lookup_order"},{"max":1,"name":"refund"}]', JSON.stringify(a.tools));
    ok("ai-noleak", JSON.stringify(a.noleak) === '["card_number","api_key"]');
    ok("ai-effect", JSON.stringify(calls[0]?.effects) === '[{"kind":"ai.call","model":"support-bot"}]');
    ok("ai-handler-effect", ai.nodes.some((n) => n.op === "handler" && JSON.stringify(n.effects).includes('"ai.call"')));
  }
  const mcp = existsSync(join(GOLD, "44-mcp-dialect")) && (await lift("44-mcp-dialect"));
  ok("gold-44", mcp);
  if (mcp) {
    ok("mcp-tool-count", mcp.res.mcpToolCount === 3, String(mcp.res.mcpToolCount));
    const paths = mcp.nodes.filter((n) => n.op === "route" && n.attrs?.method === "MCP").map((n) => n.attrs.path).sort();
    ok("mcp-paths-use-at", JSON.stringify(paths) === '["/mcp/billing/invoice","/mcp/lookup_order","/mcp/refund"]', JSON.stringify(paths));
    const shaped = mcp.nodes.filter((n) => n.op === "request.field" && n.attrs?.shape);
    ok("mcp-param-shapes", shaped.length === 4, String(shaped.length));
    ok("mcp-chat-ai-call", mcp.nodes.filter((n) => n.op === "ai.call").length === 1);
  }
  const pass = checks.every((c) => c.ok);
  return { kind: CWL_AI_CALL_SMOKE_KIND, ok: pass, checks };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await runCwlAiCallSmoke();
  for (const c of r.checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.id}${c.detail ? ` ${c.detail}` : ""}`);
  process.exit(r.ok ? 0 : 1);
}
