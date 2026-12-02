/**
 * MCP TypeScript SDK peel: `new McpServer(...)` + `server.tool(...)` / `server.registerTool(...)`
 * -> CWL `mcp server` block (RFC-0048) with zod params mapped to RFC-0046 value shapes.
 * Translate-only (D6442/D6447): maps only what the zod schema states; every other
 * construct becomes a module `hole` (never approximated). Tool handler bodies are not
 * translated (the RFC-0048 tool declaration carries params + result only).
 */
import ts from "typescript";
import { printCwlLiteral, printValueShape } from "./cwl-print.mjs";

const strLit = (n) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : undefined);
const intLit = (n) => (n && ts.isNumericLiteral(n) && Number.isInteger(Number(n.text)) ? Number(n.text) : undefined);
const holeId = (s) => String(s).replace(/[^A-Za-z0-9_:.-]/g, "_");

/**
 * zod expression -> { shape, losses }. shape is null when the param cannot be expressed.
 * @param {ts.Expression} expr
 */
export function zodToValueShape(expr) {
  const chain = [];
  let cur = expr;
  while (ts.isCallExpression(cur) && ts.isPropertyAccessExpression(cur.expression)) {
    chain.unshift({ name: cur.expression.name.text, args: cur.arguments });
    cur = cur.expression.expression;
  }
  // chain[0] is the z.<base>(...) call; cur is the `z` identifier.
  if (!ts.isIdentifier(cur) || chain.length === 0) return { shape: null, losses: ["zod-expr"] };
  const [base, ...mods] = chain;
  const losses = [];
  let shape = null;
  if (base.name === "string" && base.args.length === 0) shape = { kind: "string" };
  else if (base.name === "number" && base.args.length === 0) shape = { kind: "int", needInt: true };
  else if (base.name === "boolean" && base.args.length === 0) shape = { kind: "bool" };
  else if (base.name === "enum" && base.args.length === 1 && ts.isArrayLiteralExpression(base.args[0])) {
    const vals = base.args[0].elements.map(strLit);
    if (vals.length && vals.every((v) => v !== undefined)) shape = { kind: "enum", enum: vals };
    else losses.push("enum");
  } else losses.push(`z.${base.name}`);
  let required = true;
  let sawInt = false;
  for (const m of mods) {
    const n = intLit(m.args[0]);
    if (m.name === "optional" && m.args.length === 0) required = false;
    else if (m.name === "describe") continue; // documentation only, no value semantics
    else if (shape?.kind === "int" && m.name === "int" && m.args.length === 0) sawInt = true;
    else if (shape && shape.kind !== "enum" && shape.kind !== "bool" && ["min", "max", "gte", "lte"].includes(m.name) && n !== undefined) {
      shape[["min", "gte"].includes(m.name) ? "min" : "max"] = n;
    } else if (shape?.kind === "string" && m.name === "length" && n !== undefined) shape.min = shape.max = n;
    else if (shape?.kind === "string" && m.name === "regex" && m.args.length >= 1 && ts.isRegularExpressionLiteral(m.args[0])) {
      // zod regex is an unanchored search; CWL pattern is anchored, so only /^...$/ means the same.
      const mm = /^\/\^(.*)\$\/$/.exec(m.args[0].text);
      if (mm && !/["\n\r|]/.test(mm[1]) && m.args.length === 1) shape.pattern = mm[1];
      else losses.push("regex");
    } else losses.push(m.name);
  }
  if (shape?.needInt && !sawInt) {
    losses.push("number-not-int");
    shape = null;
  }
  if (shape) {
    delete shape.needInt;
    if (required) shape.required = true;
  }
  return { shape, losses };
}

/**
 * @param {string} source TypeScript source of an MCP SDK server module
 * @param {{ fileName?: string, moduleName?: string }} [opts]
 * @returns {{ text: string, server: { id: string, tools: object[] } | null, holes: string[] }}
 */
export function mcpSdkToCwl(source, opts = {}) {
  const sf = ts.createSourceFile(opts.fileName ?? "server.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const holes = [];
  const tools = [];
  let serverId = null;
  let serverVar = null;
  const visit = (node) => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "McpServer") {
      const info = node.arguments?.[0];
      const name = info && ts.isObjectLiteralExpression(info) ? info.properties.find((p) => p.name?.text === "name") : undefined;
      const id = name && ts.isPropertyAssignment(name) ? strLit(name.initializer) : undefined;
      if (serverId !== null) holes.push("mcp-multiple-servers");
      else if (id) serverId = id;
      else holes.push("mcp-server-name");
      if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) serverVar ??= node.parent.name.text;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === serverVar) {
      const method = node.expression.name.text;
      const args = [...node.arguments];
      const name = strLit(args[0]);
      if (["resource", "registerResource", "prompt", "registerPrompt"].includes(method)) {
        holes.push(`mcp-${method.replace(/^register/, "").toLowerCase()}-unsupported:${holeId(name ?? "?")}`);
      } else if (method === "tool" || method === "registerTool") {
        if (!name || !/^[a-zA-Z_]\w*$/.test(name)) holes.push(`mcp-tool-name:${holeId(name ?? "?")}`);
        else {
          let shapeNode;
          if (method === "tool") {
            if (strLit(args[1]) !== undefined) args.splice(1, 1); // optional description
            if (args.length > 2) shapeNode = args[1];
          } else {
            const cfg = args[1];
            const prop = cfg && ts.isObjectLiteralExpression(cfg) ? cfg.properties.find((p) => p.name?.text === "inputSchema") : undefined;
            if (prop && ts.isPropertyAssignment(prop)) shapeNode = prop.initializer;
          }
          const params = [];
          if (shapeNode && !ts.isObjectLiteralExpression(shapeNode)) holes.push(`mcp-input-schema:${name}`);
          else if (shapeNode) {
            for (const p of shapeNode.properties) {
              const pname = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined;
              if (!pname || !/^[a-zA-Z_]\w*$/.test(pname) || !ts.isPropertyAssignment(p)) {
                holes.push(`mcp-param:${name}.${holeId(pname ?? "?")}`);
                continue;
              }
              const { shape, losses } = zodToValueShape(p.initializer);
              holes.push(...losses.map((l) => `shape-${holeId(l)}:${name}.${pname}`));
              if (shape) params.push({ name: pname, shape });
              else holes.push(`mcp-param-dropped:${name}.${pname}`);
            }
          }
          // The SDK handler's return is runtime content; RFC-0048 needs a result kind.
          tools.push({ name, params, result: "json" });
          holes.push(`mcp-result-unspecified:${name}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (serverId === null && tools.length) holes.push("mcp-server-name");
  const id = serverId ?? "mcp-server";
  const lines = [`module ${opts.moduleName ?? "mcp_server"};`, "", `mcp server ${printCwlLiteral(id)} {`];
  for (const t of tools) lines.push(`  tool ${t.name}(${t.params.map((p) => `${p.name}: ${printValueShape(p.shape)}`).join(", ")}) -> ${t.result};`);
  lines.push("}");
  for (const h of new Set(holes)) lines.push(`hole ${h};`);
  return { text: lines.join("\n") + "\n", server: tools.length || serverId ? { id, tools } : null, holes: [...new Set(holes)] };
}
