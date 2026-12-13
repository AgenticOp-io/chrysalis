import { describe, expect, test } from "vitest";
import { emitHandlerBody, honoHttpProfile } from "@chrysalis/emit-shared";
import { ModuleBuilder, T, dataDialect, phpLocator, webRequest } from "@chrysalis/webir";

describe("emit-hono: handler whose value is a bare object literal", () => {
  test("replies JSON (not empty html) and drops no-runtime cwl effect marker calls", () => {
    const m = new ModuleBuilder({ sourceApp: "tail-literal" });
    const data = dataDialect.builders(m);
    const web = webRequest.builders(m);
    let line = 1;
    const loc = () => phpLocator("app.cwl", line++, 1);
    const eff = data.call({
      callee: "__cwl_effect_auth_require",
      args: [data.literal({ value: "sid", type: T.string, origin: loc() })],
      type: T.void,
      origin: loc(),
    });
    const obj = data.call({
      callee: "__object_literal",
      args: [
        data.literal({ value: "ok", type: T.string, origin: loc() }),
        data.literal({ value: true, type: T.bool, origin: loc() }),
      ],
      type: T.unknown,
      origin: loc(),
    });
    const body = data.block({ statements: [eff, obj], origin: loc() });
    const handler = web.handler({ attrs: { name: "me", input: T.unknown, output: T.unknown }, body, effects: [], origin: loc() });
    m.addRoot(web.route({ attrs: { method: "GET", path: "/me", pathParams: [] }, handler, origin: loc() }));
    const { body: out } = emitHandlerBody(m.finish(), handler, undefined, honoHttpProfile);
    expect(out).toContain("JSON.stringify(({ ok: true }))");
    expect(out).toContain("return __respond(c, __html, __status);");
    expect(out).not.toMatch(/__cwl_effect_auth_require\(/);
  });
});
