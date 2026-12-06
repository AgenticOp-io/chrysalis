import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "orders", version: "1.0.0" });

server.tool(
  "search_orders",
  "Search orders by free text",
  {
    query: z.string().min(1).max(80),
    status: z.enum(["open", "shipped", "cancelled"]).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  },
  async ({ query, status, limit }) => ({ content: [{ type: "text", text: JSON.stringify({ query, status, limit }) }] }),
);

server.tool(
  "get_order",
  { orderId: z.string().regex(/^ord_[0-9]+$/) },
  async ({ orderId }) => ({ content: [{ type: "text", text: orderId }] }),
);

server.registerTool(
  "cancel_order",
  {
    description: "Cancel an order",
    inputSchema: { orderId: z.string().min(1), notify: z.boolean().optional(), reason: z.string().email().optional() },
  },
  async ({ orderId }) => ({ content: [{ type: "text", text: `cancelled ${orderId}` }] }),
);

server.registerTool(
  "update_address",
  {
    inputSchema: {
      orderId: z.string(),
      address: z.object({ street: z.string(), zip: z.string() }),
      priority: z.union([z.literal("a"), z.literal("b")]),
    },
  },
  async () => ({ content: [{ type: "text", text: "ok" }] }),
);

server.resource("config", "config://app", async (uri) => ({ contents: [{ uri: uri.href, text: "{}" }] }));

await server.connect(new StdioServerTransport());
