import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, test } from "vitest";
import { emit as emitHono } from "@chrysalis/emit-hono";

const ROOT = resolve(import.meta.dirname, "../../..");
const CWL = `module m;
mcp server "orders" {
  tool lookup_order(order_id: string(max=20) required) -> json;
  tool refund(order_id: string(max=20) required, amount: int(max=500)) -> json;
}
mcp server "ops" at "/mcp/ops" {
  tool ping() -> json;
}
`;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// RFC 0048: mcp servers lower to real POST routes (404 on /mcp was the attack-corpus legit-mcp gap).
test("mcp server blocks emit a POST route per path, JSON reply, one hole per tool", async () => {
  const hub = (f: string) => import(pathToFileURL(join(ROOT, "scripts/hub-ingest", f)).href);
  const webir = await hub("shared.mjs").then((s) => s.loadWebir());
  const builder = new webir.ModuleBuilder({ sourceApp: "mcp" });
  const { liftCwlFileToWebir } = await hub("cwl-ingest.mjs");
  liftCwlFileToWebir({ webir, builder, wr: webir.webRequest.builders(builder), source: CWL, file: "t.cwl", language: "cwl" });
  const out = mkdtempSync(join(tmpdir(), "mcp-"));
  dirs.push(out);
  await emitHono({ module: builder.finish(), outDir: out });
  const server = readFileSync(join(out, "src/server.ts"), "utf8");
  expect(server).toContain('app.post("/mcp", mcp_orders)');
  expect(server).toContain('app.post("/mcp/ops", mcp_ops)');
  const h = readFileSync(join(out, "src/handlers/mcp_orders.ts"), "utf8");
  expect(h).toContain('JSON.stringify(({ jsonrpc: "2.0", error: "mcp-tool-not-implemented" }))');
  expect(h).toContain("hole:mcp_tool_impl_orders_lookup_order");
  expect(h).toContain("hole:mcp_tool_impl_orders_refund");
});
