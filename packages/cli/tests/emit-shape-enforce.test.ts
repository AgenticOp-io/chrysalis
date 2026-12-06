import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import ts from "typescript";
import { emit as emitHono } from "@chrysalis/emit-hono";
import { emit as emitFastify } from "@chrysalis/emit-fastify";

const ROOT = resolve(import.meta.dirname, "../../..");
const CWL = `@route POST "/items"
handler create_item {
  effects: none;
  content-type "application/json";
  status 201;
  query limit: int(min=1, max=50) = 10;
  query kind: enum("a","b");
  body name: string(min=2, max=8, pattern="[a-z]+") required;
  return { name: "ok" };
}

@route GET "/plain"
handler plain {
  effects: none;
  content-type "application/json";
  return { ok: "yes" };
}
`;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function lift() {
  const hub = (f: string) => import(pathToFileURL(join(ROOT, "scripts/hub-ingest", f)).href);
  const webir = await hub("shared.mjs").then((s) => s.loadWebir());
  const builder = new webir.ModuleBuilder({ sourceApp: "shape-enforce" });
  const { liftCwlFileToWebir } = await hub("cwl-ingest.mjs");
  liftCwlFileToWebir({ webir, builder, wr: webir.webRequest.builders(builder), source: CWL, file: "t.cwl", language: "cwl" });
  return builder.finish();
}

describe("emitted Hono/Fastify enforce declared value shapes (RFC 0046)", () => {
  for (const [name, emit, guard] of [
    ["hono", emitHono, /app\.post\("\/items", shapeGuard\("[^"]+"\), /],
    ["fastify", emitFastify, /app\.post\("\/items", \{ preHandler: shapeGuard\("[^"]+"\) \}, /],
  ] as const) {
    test(`${name}: guard on shaped route only; checker returns 400 reasons`, async () => {
      const out = mkdtempSync(join(tmpdir(), `shape-${name}-`));
      dirs.push(out);
      await emit({ module: await lift(), outDir: out });
      const server = readFileSync(join(out, "src/server.ts"), "utf8");
      expect(server).toMatch(guard);
      expect(server).not.toMatch(/app\.get\("\/plain", shapeGuard/);

      const js = ts.transpileModule(readFileSync(join(out, "src/shapes.ts"), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const mod = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
      const h = Object.keys(mod.SHAPES)[0]!;
      const ok = { name: "abc" };
      expect(mod.firstShapeReject(h, { limit: "5" }, ok)).toBeNull();
      expect(mod.firstShapeReject(h, {}, ok)).toBeNull();
      expect(mod.firstShapeReject(h, { limit: "x" }, ok)).toMatchObject({ status: 400, reason: "shape.type", param: "limit" });
      expect(mod.firstShapeReject(h, { limit: "99" }, ok)).toMatchObject({ reason: "shape.range" });
      expect(mod.firstShapeReject(h, { kind: "z" }, ok)).toMatchObject({ reason: "shape.enum", param: "kind" });
      expect(mod.firstShapeReject(h, {}, {})).toMatchObject({ reason: "shape.required", param: "name" });
      expect(mod.firstShapeReject(h, {}, { name: "a" })).toMatchObject({ reason: "shape.length" });
      expect(mod.firstShapeReject(h, {}, { name: "ABC" })).toMatchObject({ reason: "shape.pattern" });
    });
  }
});
