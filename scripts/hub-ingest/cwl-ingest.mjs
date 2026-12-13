/**
 * CWL → WebIR ingest (direct; no lossy lift).
 */
import { emitHubRoute, hubHandlerBodyHole, hubOrigin, HUB_T, lowerHubLiteral, lowerHubPageWithLoadBody, lowerHubPageWithLoadAndUiBody } from "./hub-lift-webir-route.mjs";
import { lowerCwlHtmlTemplateBody } from "./cwl-html-template.mjs";
import { lowerCwlUiTreeBody, resolveCwlUiComponent } from "./cwl-ui-tree.mjs";
import {
  chromeHasDeviceSlot,
  chromeHasDrawerTargets,
  chromeHasHeadSlot,
  chromeHasLinkGroups,
  chromeHasYearSlot,
  composeLayoutChromeHtml,
  cwlMetaCardHasFacts,
  surfaceHasDocumentSlot,
  surfaceHasFormSlot,
  surfaceHasImageSlot,
  surfaceHasScriptSlot,
  surfaceHasStyleSlot,
} from "./cwl-layout.mjs";
import { parseCwlModuleResolved, resolveCwlModuleFromPath } from "./cwl-module-graph.mjs";
import { liftCwlModuleMiddlewareToWebir } from "./hub-cwl-middleware.mjs";
import { liftCwlAuthPresetsToWebir } from "./hub-cwl-auth-presets.mjs";
import { cwlEffectsToWebir, wrapCwlCookiePurposes, wrapCwlExecutableEffects } from "./hub-cwl-effects.mjs";
import { cwlPathParamsForWebir, extractPathParamsFromCwlPath } from "./hub-cwl-path-params.mjs";
import { appendForeachBindings, wrapWithEarlyGuards } from "./cwl-control-lower.mjs";

/**
 * @param {string} language
 * @param {string} ext
 */
export function canCwlIngest(language, ext) {
  return language === "cwl" && ext.toLowerCase() === ".cwl";
}

/**
 * Lower a path/query param reference to a WebIR request field, wrapping it in a
 * `?? default` binop when the CWL declaration carried a default (`query q = "";`).
 * @param {object} ctx
 * @param {"path" | "query"} source
 * @param {{ name?: string, default?: unknown }} value
 * @param {{ file: string, line: number, column: number }} origin
 */
function lowerCwlParamField(ctx, source, value, origin) {
  const { data, webir } = ctx;
  const field = data.requestField({
    source,
    name: value.name,
    type: HUB_T.string,
    origin,
    provenance: [webir.provenance("hub-ingest", `cwl:${source}-param`)],
  });
  if (!Object.prototype.hasOwnProperty.call(value, "default")) return field;
  const fallback = lowerHubLiteral(ctx, value.default, { file: origin.file, line: origin.line });
  return data.binOp({
    operator: "??",
    left: field,
    right: fallback,
    type: HUB_T.string,
    origin,
    provenance: [webir.provenance("hub-ingest", `cwl:${source}-param-default`)],
  });
}

/**
 * @param {object} ctx
 * @param {Array<{ key: string, value: { kind: string, value?: unknown, name?: string } }>} entries
 * @param {{ file: string, line?: number }} loc
 */
function lowerObjectEntriesBody(ctx, entries, loc) {
  const { data, webir, file } = ctx;
  const origin = { file, line: loc.line ?? 1, column: 1 };
  const flat = [];
  for (const { key, value } of entries) {
    flat.push(
      data.literal({
        value: key,
        type: HUB_T.string,
        origin,
        provenance: [webir.provenance("hub-ingest", "cwl:object-key")],
      }),
    );
    if (value.kind === "pathParam" && value.name) {
      flat.push(lowerCwlParamField(ctx, "path", value, origin));
      continue;
    }
    if (value.kind === "queryParam" && value.name) {
      flat.push(lowerCwlParamField(ctx, "query", value, origin));
      continue;
    }
    if (value.kind === "headerParam" && value.name) {
      flat.push(
        data.requestField({
          source: "header",
          name: value.name,
          type: HUB_T.string,
          origin,
          provenance: [webir.provenance("hub-ingest", "cwl:header")],
        }),
      );
      continue;
    }
    if (value.kind === "cookieParam" && value.name) {
      flat.push(
        data.requestField({
          source: "cookie",
          name: value.name,
          type: HUB_T.string,
          origin,
          provenance: [webir.provenance("hub-ingest", "cwl:cookie")],
        }),
      );
      continue;
    }
    if (value.kind === "bodyParam" && value.name) {
      const name = String(value.name);
      const files = ctx.multipartFiles ?? [];
      const fields = ctx.multipartFields ?? [];
      const locator = files.includes(name)
        ? "cwl:multipart-file"
        : fields.includes(name)
          ? "cwl:multipart-field"
          : "cwl:body";
      flat.push(
        data.requestField({
          source: "body",
          name,
          type: HUB_T.string,
          origin,
          provenance: [webir.provenance("hub-ingest", locator)],
        }),
      );
      continue;
    }
    const val = value.value;
    if (Array.isArray(val)) {
      const arrayArgs = val.map((item) =>
        data.literal({
          value: item,
          type:
            typeof item === "string"
              ? HUB_T.string
              : typeof item === "boolean"
                ? HUB_T.bool
                : typeof item === "number"
                  ? HUB_T.int
                  : HUB_T.unknown,
          origin,
          provenance: [webir.provenance("hub-ingest", "cwl:array-val")],
        }),
      );
      flat.push(
        data.call({
          callee: "__array_literal",
          args: arrayArgs,
          type: HUB_T.unknown,
          origin,
          provenance: [webir.provenance("hub-ingest", "cwl:array")],
        }),
      );
      continue;
    }
    const t =
      typeof val === "string"
        ? HUB_T.string
        : typeof val === "boolean"
          ? HUB_T.bool
          : typeof val === "number"
            ? HUB_T.int
            : HUB_T.unknown;
    flat.push(
      data.literal({
        value: val,
        type: t,
        origin,
        provenance: [webir.provenance("hub-ingest", "cwl:object-val")],
      }),
    );
  }
  return data.call({
    callee: "__object_literal",
    args: flat,
    type: HUB_T.unknown,
    origin,
    provenance: [webir.provenance("hub-ingest", "cwl:object")],
  });
}

/**
 * Lower structured object to __object_literal call pattern.
 */
function lowerObjectBody(ctx, obj, loc) {
  const entries = Object.entries(obj).map(([key, val]) => ({
    key,
    value: { kind: "literal", value: val },
  }));
  return lowerObjectEntriesBody(ctx, entries, loc);
}

function nonEmptyShapes(v) {
  return v && (Object.keys(v.query ?? {}).length || Object.keys(v.body ?? {}).length) ? v : undefined;
}

/**
 * RFC 0048: an mcp server is reached over HTTP at its `at` path (default /mcp). One POST route per distinct path.
 * The source declares tool signatures only, never tool bodies, so the reply is an honest JSON not-implemented
 * answer plus a hole per tool. Param shapes live in a JSON-RPC body, so Secure enforces them, not flat route shapes.
 */
export function cwlMcpServerRoutes(servers) {
  const byPath = new Map();
  for (const sv of servers ?? []) byPath.set(sv.at, [...(byPath.get(sv.at) ?? []), sv]);
  return [...byPath].map(([path, svs]) => ({
    method: "POST",
    path,
    name: "mcp_" + svs.map((sv) => sv.id).join("_").replace(/[^A-Za-z0-9_]/g, "_"),
    line: 1,
    surfaceKind: "api",
    effects: [],
    valueShapes: { query: {}, body: {} },
    attachmentHoles: svs.flatMap((sv) => sv.tools.map((t) => `mcp-tool-impl:${sv.id}/${t.name}`)),
    body: {
      kind: "object",
      entries: [
        { key: "jsonrpc", value: { kind: "literal", value: "2.0" } },
        { key: "error", value: { kind: "literal", value: "mcp-tool-not-implemented" } },
      ],
    },
  }));
}

/**
 * @param {object} opts
 */
export function liftCwlFileToWebir(opts) {
  const { webir, builder, wr, source, file, language } = opts;
  const data = webir.dataDialect.builders(builder);
  const effect = webir.effectDialect.builders(builder);
  const ctx = { data, webir, file };
  const parsed = opts.entryPath
    ? resolveCwlModuleFromPath(opts.entryPath)
    : parseCwlModuleResolved(source, file, { baseDir: opts.baseDir });
  const wrBuilders = wr ?? webir.webRequest.builders(builder);
  let middlewareUseCount = 0;
  let middlewareRootCount = 0;
  if (parsed.moduleUses?.length) {
    const mw = liftCwlModuleMiddlewareToWebir(parsed.moduleUses, { file, builder, wr: wrBuilders, webir });
    middlewareUseCount = mw.middlewareUseCount;
    middlewareRootCount = mw.middlewareRootCount;
  }
  if (parsed.moduleAuthUses?.length) {
    liftCwlAuthPresetsToWebir(parsed.moduleAuthUses, { file, builder, wr: wrBuilders, webir });
  }
  const routes = [...parsed.routes, ...cwlMcpServerRoutes(parsed.mcpServers)];
  if (routes.length === 0 && middlewareUseCount === 0) {
    return { routeCount: 0, astRouteCount: 0, usedAst: false, middlewareUseCount, middlewareRootCount };
  }

  for (const r of routes) {
    let valueId;
    const loc = { file, line: r.line };
    ctx.multipartFields = r.handlerMultipartFields ?? [];
    ctx.multipartFiles = r.handlerMultipartFiles ?? [];
    const htmlRepeats = Array.isArray(r.htmlRepeats) ? r.htmlRepeats : [];
    const htmlBindings = {
      path: r.handlerPathParams ?? [],
      query: r.handlerQueryParams ?? [],
      cookie: (r.handlerCookiePurposes ?? [])
        .filter((p) => p.purpose === "preference")
        .map((p) => p.name),
      load:
        r.loadBody?.kind === "object" && r.loadBody.entries
          ? r.loadBody.entries.map((e) => e.key)
          : [],
      // RFC-0031: a repeated collection renders markup per item, not a scalar.
      repeat: htmlRepeats.map((rep) => rep.collection),
      repeats: htmlRepeats,
    };
    // RFC-0029: a page that names a layout renders the shared chrome around its body.
    const headHtml = typeof r.headHtml === "string" ? r.headHtml : "";
    const pushAttachmentHole = (reason) => {
      r.attachmentHoles = Array.isArray(r.attachmentHoles) ? r.attachmentHoles : [];
      if (!r.attachmentHoles.includes(reason)) r.attachmentHoles.push(reason);
    };
    if (r.yearHost && !chromeHasYearSlot(r.layoutChromeHtml)) pushAttachmentHole("cwl:missing-year-slot");
    if (Array.isArray(r.navLinks) && r.navLinks.length && !chromeHasLinkGroups(r.layoutChromeHtml, r.navLinks)) {
      pushAttachmentHole("cwl:missing-links-slot");
    }
    if (r.deviceHost && !chromeHasDeviceSlot(r.layoutChromeHtml)) pushAttachmentHole("cwl:missing-device-slot");
    const assetSurface = `${r.layoutChromeHtml ?? ""}${headHtml}${r.body?.kind === "html" ? r.body.value : ""}`;
    if (Array.isArray(r.styles) && r.styles.length && !surfaceHasStyleSlot(assetSurface)) {
      pushAttachmentHole("cwl:missing-style-slot");
    }
    for (const image of r.images ?? []) {
      if (!surfaceHasImageSlot(assetSurface, image.id)) pushAttachmentHole("cwl:missing-image-slot");
    }
    if (Array.isArray(r.scripts) && r.scripts.length && !surfaceHasScriptSlot(assetSurface)) {
      pushAttachmentHole("cwl:missing-script-slot");
    }
    for (const form of r.forms ?? []) {
      if (!form.refused && !surfaceHasFormSlot(assetSurface, form.id)) pushAttachmentHole("cwl:missing-form-slot");
    }
    if (r.drawer && !chromeHasDrawerTargets(r.layoutChromeHtml, r.drawer)) {
      pushAttachmentHole("cwl:missing-drawer-target");
    }
    const documentSurface = assetSurface;
    if (r.charset && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:charset -->")) {
      pushAttachmentHole("cwl:missing-charset-slot");
    }
    if (r.viewportDevice && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:viewport -->")) {
      pushAttachmentHole("cwl:missing-viewport-slot");
    }
    if (typeof r.title === "string" && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:title -->")) {
      pushAttachmentHole("cwl:missing-title-slot");
    }
    if (typeof r.description === "string" && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:description -->")) {
      pushAttachmentHole("cwl:missing-description-slot");
    }
    if (Array.isArray(r.icons) && r.icons.length) {
      const imageIds = new Set((r.images ?? []).map((image) => image.id));
      if (r.icons.some((icon) => !imageIds.has(icon.id))) pushAttachmentHole("cwl:unknown-icon");
      if (!surfaceHasDocumentSlot(documentSurface, "<!-- cwl:icon -->")) pushAttachmentHole("cwl:missing-icon-slot");
    }
    if (Array.isArray(r.alternates) && r.alternates.length && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:alternate -->")) {
      pushAttachmentHole("cwl:missing-alternate-slot");
    }
    if (Array.isArray(r.jsonlds) && r.jsonlds.length && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:jsonld -->")) {
      pushAttachmentHole("cwl:missing-jsonld-slot");
    }
    if (Array.isArray(r.preconnects) && r.preconnects.length && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:preconnect -->")) {
      pushAttachmentHole("cwl:missing-preconnect-slot");
    }
    if (cwlMetaCardHasFacts(r.metaCard) && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:meta -->")) {
      pushAttachmentHole("cwl:missing-meta-slot");
    }
    if (typeof r.canonical === "string" && !surfaceHasDocumentSlot(documentSurface, "<!-- cwl:canonical -->")) {
      pushAttachmentHole("cwl:missing-canonical-slot");
    }
    if (headHtml && !chromeHasHeadSlot(r.layoutChromeHtml)) pushAttachmentHole("cwl:missing-head-slot");
    const pageHtml =
      r.body.kind === "html"
        ? composeLayoutChromeHtml(r.layoutChromeHtml, r.body.value, {
            head: headHtml,
            charset: r.charset,
            viewportDevice: r.viewportDevice,
            title: r.title,
            description: r.description,
            canonical: r.canonical,
            metaCard: r.metaCard,
            icons: r.icons,
            alternates: r.alternates,
            jsonlds: r.jsonlds,
            preconnects: r.preconnects,
            pageName: r.name,
            navId: r.navId,
            links: r.navLinks,
            drawer: r.drawer,
            styles: r.styles,
            images: r.images,
            scripts: r.scripts,
            forms: r.forms,
            hostFirebase: r.hostFirebase,
          })
        : null;
    if (r.loadBody && r.body.kind === "html" && r.loadBody.kind === "object" && r.loadBody.entries) {
      const redirectEntry = r.loadBody.entries.find((e) => e.key === "redirect");
      const errorEntry = r.loadBody.entries.find((e) => e.key === "error");
      if (redirectEntry?.value?.kind === "literal") {
        const locId = lowerHubLiteral(ctx, redirectEntry.value.value, loc);
        valueId = effect.redirect({
          location: locId,
          origin: hubOrigin(file, r.line ?? 1),
          provenance: [webir.provenance("hub-ingest", "cwl-load-redirect")],
        });
      } else if (errorEntry?.value?.kind === "literal") {
        const msgEntry = r.loadBody.entries.find((e) => e.key === "message");
        const msgId =
          msgEntry?.value?.kind === "literal" ? lowerHubLiteral(ctx, msgEntry.value.value, loc) : null;
        valueId = effect.httpError({
          status: Number(errorEntry.value.value),
          message: msgId,
          origin: hubOrigin(file, r.line ?? 1),
          provenance: [webir.provenance("hub-ingest", "cwl-load-error")],
        });
      } else {
        const loadValueId = lowerObjectEntriesBody(ctx, r.loadBody.entries, loc);
        valueId = lowerHubPageWithLoadBody(ctx, loadValueId, pageHtml, loc, wrBuilders, htmlBindings);
      }
    } else if (
      r.loadBody &&
      r.body.kind === "ui" &&
      r.loadBody.kind === "object" &&
      r.loadBody.entries
    ) {
      let tree = r.body.tree;
      if (r.body.componentRef) {
        tree = resolveCwlUiComponent(parsed.components ?? [], r.body.componentRef, r.body.props ?? []);
        if (!tree) {
          valueId = hubHandlerBodyHole(ctx, `cwl:unknown-component:${r.body.componentRef}`, loc);
        }
      }
      if (tree) {
        const loadValueId = lowerObjectEntriesBody(ctx, r.loadBody.entries, loc);
        valueId = lowerHubPageWithLoadAndUiBody(ctx, loadValueId, tree, loc, htmlBindings);
      }
    } else if (r.body.kind === "literal") {
      valueId = lowerHubLiteral(ctx, r.body.value, loc);
    } else if (r.body.kind === "object" && r.body.entries) {
      valueId = lowerObjectEntriesBody(ctx, r.body.entries, loc);
    } else if (r.body.kind === "object" && r.body.value) {
      valueId = lowerObjectBody(ctx, r.body.value, loc);
    } else if ((r.body.kind === "pathParam" || r.body.kind === "queryParam") && r.body.name) {
      valueId = lowerCwlParamField(
        ctx,
        r.body.kind === "pathParam" ? "path" : "query",
        r.body,
        { file, line: r.line ?? 1, column: 1 },
      );
    } else if (r.body.kind === "proxy") {
      // RFC-0033: declare the upstream target; the host performs the forward.
      const targetId = data.literal({
        value: r.body.target,
        type: HUB_T.string,
        origin: hubOrigin(file, r.line ?? 1),
        provenance: [webir.provenance("hub-ingest", "cwl:proxy-target")],
      });
      // Params reused by the target are real data dependencies, not text.
      const proxyParamFields = extractPathParamsFromCwlPath(r.body.target).map((name) =>
        data.requestField({
          source: "path",
          name,
          type: HUB_T.string,
          origin: hubOrigin(file, r.line ?? 1),
          provenance: [webir.provenance("hub-ingest", "cwl:proxy-path-param")],
        }),
      );
      valueId = data.call({
        callee: "__cwl_effect_upstream_proxy",
        args: [targetId, ...proxyParamFields],
        type: HUB_T.unknown,
        origin: hubOrigin(file, r.line ?? 1),
        provenance: [webir.provenance("hub-ingest", "cwl:proxy-upstream")],
      });
    } else if (r.body.kind === "html") {
      valueId = lowerCwlHtmlTemplateBody(ctx, pageHtml, loc, wrBuilders, htmlBindings);
    } else if (r.body.kind === "ui") {
      let tree = r.body.tree;
      if (r.body.componentRef) {
        tree = resolveCwlUiComponent(parsed.components ?? [], r.body.componentRef, r.body.props ?? []);
        if (!tree) {
          valueId = hubHandlerBodyHole(ctx, `cwl:unknown-component:${r.body.componentRef}`, loc);
        }
      }
      if (tree) {
        valueId = lowerCwlUiTreeBody(ctx, tree, loc, htmlBindings);
      }
    } else {
      valueId = hubHandlerBodyHole(ctx, r.body.reason ?? "cwl:hole", loc);
    }
    // RFC-0024: attachment holes coexist with a return body — declare in WebIR, don't drop.
    // Fat Convert ingest must match pillar thin `cwl-ingest` (CWL-SCRIPTS-CANONICAL).
    const attachmentHoles = Array.isArray(r.attachmentHoles) ? r.attachmentHoles : [];
    if (attachmentHoles.length > 0 && r.body?.kind !== "hole" && valueId) {
      const holeIds = attachmentHoles.map((reason) =>
        hubHandlerBodyHole(ctx, reason, loc),
      );
      valueId = data.block({
        statements: [...holeIds, valueId],
        type: HUB_T.unknown,
        origin: hubOrigin(file, r.line ?? 1),
        provenance: [webir.provenance("hub-ingest", "cwl:attachment-holes")],
      });
    }
    // RFC-0030: page-level client islands alongside HTML — attach as UI metadata blocks.
    const pageIslands = Array.isArray(r.pageIslands) ? r.pageIslands : [];
    if (pageIslands.length > 0 && valueId) {
      const islandIds = pageIslands.map((island) => lowerCwlUiTreeBody(ctx, island, loc, htmlBindings));
      valueId = data.block({
        statements: [...islandIds, valueId],
        type: HUB_T.unknown,
        origin: hubOrigin(file, r.line ?? 1),
        provenance: [webir.provenance("hub-ingest", "cwl:page-islands")],
      });
    }
    valueId = wrapCwlExecutableEffects({ data, webir, builder, file }, valueId, r.effects ?? [], loc);
    valueId = wrapCwlCookiePurposes(
      { data, webir, file },
      valueId,
      r.handlerCookiePurposes ?? [],
      loc,
    );
    // RFC-0021 / CWL 1.0.8–1.0.9: earlyGuards (+ else) then foreachBindings (opaque g_* skipped).
    valueId = wrapWithEarlyGuards(ctx, valueId, r.earlyGuards ?? [], r, wrBuilders, lowerObjectEntriesBody);
    valueId = appendForeachBindings(ctx, valueId, r.foreachBindings ?? [], r, wrBuilders, lowerObjectEntriesBody);
    const status = r.responseStatus ?? 200;
    const contentType =
      r.responseContentType ??
      (r.surfaceKind === "page" || r.body.kind === "html" || r.body.kind === "ui" ? "text/html; charset=utf-8" : undefined);
    const kind = contentType?.includes("json")
      ? "json"
      : contentType?.includes("html")
        ? "html"
        : contentType
          ? "text"
          : "json";
    /** @type {Record<string, string>} */
    const responseHeaderBag = {};
    for (const h of r.responseHeaders ?? []) {
      if (!h?.name || !Object.prototype.hasOwnProperty.call(h, "default")) continue;
      const v = h.default;
      responseHeaderBag[String(h.name).toLowerCase()] =
        v === null || v === undefined ? "" : typeof v === "string" ? v : String(v);
    }
    if (r.redirect?.path) responseHeaderBag.location = r.redirect.path;
    const hasResponseHeaders = Object.keys(responseHeaderBag).length > 0;
    let bodyId = valueId;
    const pageLoadHtml = Boolean(r.loadBody && r.body.kind === "html");
    const pageLoadUi = Boolean(r.loadBody && r.body.kind === "ui");
    const htmlAlreadyResponded = r.body.kind === "html" || pageLoadHtml;
    const redirectStatus = r.redirect?.path ? (r.redirect.status ?? 302) : null;
    const responseStatus = redirectStatus ?? status;
    if (
      !htmlAlreadyResponded &&
      !pageLoadUi &&
      (responseStatus !== 200 || contentType || hasResponseHeaders)
    ) {
      const streamSse = r.streamKind === "sse" || contentType === "text/event-stream";
      bodyId = wrBuilders.response({
        attrs: {
          status: responseStatus,
          kind,
          ...(contentType ? { contentType } : {}),
          ...(hasResponseHeaders ? { headers: responseHeaderBag } : {}),
        },
        value: valueId,
        origin: hubOrigin(file, r.line ?? 1),
        provenance: [
          webir.provenance(
            "hub-ingest",
            r.redirect?.path
              ? "cwl:redirect"
              : streamSse
              ? "cwl:stream-sse"
              : contentType
                ? "cwl:response-content-type"
                : hasResponseHeaders
                  ? "cwl:response-header"
                  : "cwl:response-status",
          ),
        ],
      });
    }
    // RFC 0047/0048: route.ai lowers to an ai.call node; server tool max fills tools the route leaves unbounded.
    if (r.ai) {
      const declared = new Map((parsed.mcpServers ?? []).flatMap((sv) => sv.tools.map((t) => [t.name, t.max])));
      effect.aiCall({
        model: r.ai.model,
        untrusted: r.ai.untrusted,
        tools: r.ai.tools.map((t) => {
          const max = t.max ?? declared.get(t.name);
          return max === undefined ? { name: t.name } : { name: t.name, max };
        }),
        noleak: r.ai.noleak,
        origin: loc,
      });
    }
    emitHubRoute({
      webir,
      builder,
      wr: wrBuilders,
      language,
      file,
      route: {
        method: r.method,
        path: r.path,
        name: r.name,
        line: r.line,
        pathParams: cwlPathParamsForWebir(r.path),
        // RFC 0046 declared shapes; emitters enforce them (400 + reason).
        valueShapes: nonEmptyShapes(r.valueShapes),
      },
      bodyId,
      handlerEffects: cwlEffectsToWebir(r.effects),
    });
  }

  return {
    routeCount: routes.length,
    astRouteCount: routes.length,
    usedAst: true,
    middlewareUseCount,
    middlewareRootCount,
  };
}

const CWL_YEAR_SLOT = "<!-- cwl:year -->";
const CWL_DEVICE_SLOT = "<!-- cwl:device -->";

/**
 * Host document pass. The language leaves `<!-- cwl:year -->` and `<!-- cwl:device -->`.
 * The year is the caller's injected calendar year. The device query is `deviceHost.below`.
 * This does not load ao-layout.js and does not read the user agent.
 * @param {string} html
 * @param {{ year: number, devices?: string[], below?: number }} opts
 */
export function applyCwlHostDocumentTokens(html, opts) {
  const year = opts?.year;
  if (!Number.isInteger(year) || year < 1970 || year > 9999) {
    throw new Error("host year must be an injected calendar year");
  }
  const devices = (opts?.devices ?? [])
    .map((name) => String(name))
    .filter((name) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(name));
  const below = opts?.below;
  let out = String(html).split(CWL_YEAR_SLOT).join(String(year));
  if (!out.includes(CWL_DEVICE_SLOT) || devices.length < 2) return out;
  if (!Number.isInteger(below) || below < 10 || below > 9999) return out;
  out = out.split(CWL_DEVICE_SLOT).join("");
  if (out.includes("data-cwl-device=")) return out;
  const mobile = JSON.stringify(devices[0]);
  const desktop = JSON.stringify(devices[1]);
  const query = JSON.stringify(`(max-width: ${below}px)`);
  const script =
    `<script data-cwl-device="1">(function(){var q=window.matchMedia(${query});function apply(){document.documentElement.setAttribute("data-ao-device",q.matches?${mobile}:${desktop});}apply();if(q.addEventListener)q.addEventListener("change",apply);})();</script>`;
  const idx = out.lastIndexOf("</body>");
  if (idx >= 0) return `${out.slice(0, idx)}${script}${out.slice(idx)}`;
  return `${out}${script}`;
}
