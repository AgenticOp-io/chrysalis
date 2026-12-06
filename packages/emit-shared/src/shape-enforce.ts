/**
 * RFC 0046 value-shape enforcement for emitted HTTP projects. Semantics mirror
 * `runtime-cwl` enforce.ts `checkShape` (400 + reason + param).
 */
import type { NodeBase } from "@chrysalis/webir";

type ShapeMap = Readonly<Record<string, Readonly<Record<string, unknown>>>>;
export interface RouteValueShapes {
  readonly query: ShapeMap;
  readonly body: ShapeMap;
}

/** Declared shapes of a `web.request` route node, or null when it declares none. */
export function routeValueShapes(route: NodeBase): RouteValueShapes | null {
  const v = (route.attrs as { valueShapes?: RouteValueShapes }).valueShapes;
  return v && (Object.keys(v.query ?? {}).length || Object.keys(v.body ?? {}).length) ? v : null;
}

/** Emitted `src/shapes.ts` core (framework-neutral); `table` maps handler name -> shapes. */
export function buildShapesModuleSource(table: Readonly<Record<string, RouteValueShapes>>): string {
  return `// Generated from CWL RFC 0046 value shapes. Do not edit.
interface Shape { kind: string; min?: number; max?: number; pattern?: string; enum?: Array<string | number | boolean>; required?: boolean }
type Table = Record<string, { query: Record<string, Shape>; body: Record<string, Shape> }>;
export interface Reject { status: 400; reason: string; param: string }

export const SHAPES: Table = ${JSON.stringify(table, null, 2)};

function check(name: string, s: Shape, v: string | undefined): Reject | null {
  const bad = (reason: string): Reject => ({ status: 400, reason, param: name });
  if (v === undefined) return s.required ? bad("shape.required") : null;
  if (s.kind === "int") {
    if (!/^-?(0|[1-9][0-9]*)$/.test(v)) return bad("shape.type");
    const n = Number(v);
    if ((s.min !== undefined && n < s.min) || (s.max !== undefined && n > s.max)) return bad("shape.range");
  } else if (s.kind === "bool") {
    if (v !== "true" && v !== "false") return bad("shape.type");
  } else if (s.kind === "enum") {
    if (!(s.enum ?? []).some((e) => String(e) === v)) return bad("shape.enum");
  } else if ((s.min !== undefined && v.length < s.min) || (s.max !== undefined && v.length > s.max)) {
    return bad("shape.length");
  }
  if (s.pattern !== undefined) {
    let ok = false;
    try { ok = new RegExp("^(?:" + s.pattern + ")$").test(v); } catch { /* uncompilable pattern fails closed */ }
    if (!ok) return bad("shape.pattern");
  }
  return null;
}

export function hasBodyShapes(handler: string): boolean {
  return Object.keys(SHAPES[handler]?.body ?? {}).length > 0;
}

export function firstShapeReject(handler: string, query: Record<string, string | undefined>, body: Record<string, unknown>): Reject | null {
  const t = SHAPES[handler];
  if (!t) return null;
  for (const [vals, shapes] of [[query, t.query], [body, t.body]] as const) {
    for (const [name, s] of Object.entries(shapes)) {
      const raw = (vals as Record<string, unknown>)[name];
      const bad = check(name, s, raw === undefined || raw === null ? undefined : String(raw));
      if (bad) return bad;
    }
  }
  return null;
}
`;
}

/** Collect shape tables for every route that declares any, keyed by emitted handler name. */
export function collectShapeTable(
  routes: ReadonlyArray<{ routeNode: NodeBase; baseName: string }>,
): Record<string, RouteValueShapes> {
  const out: Record<string, RouteValueShapes> = {};
  for (const r of routes) {
    const s = routeValueShapes(r.routeNode);
    if (s) out[r.baseName] = s;
  }
  return out;
}

export const HONO_SHAPE_GUARD_SOURCE = `import type { MiddlewareHandler } from "hono";
import { firstShapeReject, hasBodyShapes } from "./shapes.js";

export const shapeGuard = (handler: string): MiddlewareHandler => async (c, next) => {
  let body: Record<string, unknown> = {};
  if (hasBodyShapes(handler)) {
    const ct = c.req.header("content-type") ?? "";
    body = (await (ct.includes("json") ? c.req.json() : c.req.parseBody()).catch(() => ({}))) as Record<string, unknown>;
  }
  const bad = firstShapeReject(handler, c.req.query(), body);
  if (bad) return c.json({ error: bad.reason, param: bad.param }, 400);
  await next();
};
`;

export const FASTIFY_SHAPE_GUARD_SOURCE = `import type { FastifyReply, FastifyRequest } from "fastify";
import { firstShapeReject } from "./shapes.js";

export const shapeGuard = (handler: string) => async (req: FastifyRequest, reply: FastifyReply) => {
  const bad = firstShapeReject(handler, req.query as Record<string, string | undefined>, (req.body ?? {}) as Record<string, unknown>);
  if (bad) return reply.code(400).send({ error: bad.reason, param: bad.param });
};
`;
