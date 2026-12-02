import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const shared = pathToFileURL(join(root, "scripts/hub-ingest/shared.mjs")).href;
const built = existsSync(join(root, "packages/emit-hono/dist/index.js"));

describe("hub shared.loadEmitter", () => {
  it.skipIf(!built)("resolves the hono emitter from an unrelated cwd", () => {
    const code = `import(${JSON.stringify(shared)}).then(async m => {
      const r = await m.loadEmitter("hono");
      console.log(r.kind + ":" + typeof r.emit);
    })`;
    const r = spawnSync(process.execPath, ["-e", code], { cwd: tmpdir(), encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.stdout.trim()).toBe("emit:function");
  });
});
