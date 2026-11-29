/**
 * RFC 0047 / 0048 lowering owned by Convert's lift (decision 2026-11-28):
 * `ai model ...` -> WebIR `ai.call`; `mcp server` tools -> `MCP` routes.
 * Declared only; nothing here is learned or inferred.
 */
import { emitHubRoute, hubHandlerBodyHole, hubOrigin, HUB_T } from "./hub-lift-webir-route.mjs";

/** Handler effect for a route that declares an `ai` call. */
export function cwlAiEffects(ai) {
  return ai ? [{ kind: "ai.call", model: ai.model }] : [];
}

/**
 * Prepend the route's `ai.call` node to its handler body (child of the route).
 * @param {{ webir: any, builder: any, data: any, file: string }} ctx
 */
export function wrapCwlAiCall(ctx, valueId, ai, loc) {
  if (!ai) return valueId;
  const { webir, builder, data, file } = ctx;
  const origin = hubOrigin(file, loc.line ?? 1);
  const call = webir.effectDialect.builders(builder).aiCall({
    model: ai.model,
    untrusted: ai.untrusted,
    tools: ai.tools,
    noleak: ai.noleak,
    origin,
    provenance: [webir.provenance("hub-ingest", "cwl:ai-call")],
  });
  return data.block({
    statements: [call, valueId],
    type: HUB_T.unknown,
    origin,
    provenance: [webir.provenance("hub-ingest", "cwl:ai-call-wrap")],
  });
}

/**
 * RFC 0048: each declared tool becomes route `MCP <at>/<tool>` (name `<server>/<tool>`)
 * whose body fields carry the RFC 0046 shapes. Server/tool holes stay holes.
 * @param {{ webir: any, builder: any, wr: any, data: any, file: string, language: string }} ctx
 * @returns {number} tool routes emitted
 */
export function liftCwlMcpServers(ctx, servers) {
  const { webir, builder, wr, data, file, language } = ctx;
  let n = 0;
  for (const sv of servers ?? []) {
    for (const tool of sv.tools) {
      const origin = hubOrigin(file, 1);
      const fields = tool.params.map((p) =>
        data.requestField({
          source: "body",
          name: p.name,
          type: HUB_T.string,
          shape: p.shape,
          origin,
          provenance: [webir.provenance("hub-ingest", "cwl:mcp-param")],
        }),
      );
      const holes = sv.holes.map((reason) => hubHandlerBodyHole({ data, webir, file }, reason, { file, line: 1 }));
      const body = data.block({
        statements: [...holes, ...fields],
        type: HUB_T.unknown,
        origin,
        provenance: [webir.provenance("hub-ingest", "cwl:mcp-tool")],
      });
      emitHubRoute({
        webir,
        builder,
        wr,
        language,
        file,
        route: { method: "MCP", path: `${sv.at}/${tool.name}`, name: `${sv.id}/${tool.name}`, line: 1, pathParams: [] },
        bodyId: body,
        handlerEffects: [],
      });
      n += 1;
    }
  }
  return n;
}
