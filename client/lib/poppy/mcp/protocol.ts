import { z } from "zod";

import { extractRequestMeta, type McpRequestMeta } from "../telemetry";

import { MCP_TOOL_DEFINITIONS } from "./definitions";
import { executeMcpTool } from "./handlers";

const MODERN_MCP_VERSION = "2026-07-28";
const SUPPORTED_MCP_VERSIONS = [MODERN_MCP_VERSION, "2025-11-25", "2025-06-18"] as const;
const SERVER_INFO = { name: "poudy-mcp", version: "1.0.0" } as const;
const SERVER_CAPABILITIES = { tools: {} } as const;

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

const ToolCallParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.unknown().optional(),
});

type JsonRpcId = string | number | null;

export type McpHttpResult =
  | { readonly status: 202; readonly body: null; readonly protocolVersion?: string }
  | { readonly status: 200 | 400; readonly body: Record<string, unknown>; readonly protocolVersion?: string };

const rpcResult = (id: JsonRpcId, result: unknown, protocolVersion?: string): McpHttpResult => ({
  status: 200,
  protocolVersion,
  body: { jsonrpc: "2.0", id, result },
});

const rpcError = (id: JsonRpcId, code: number, message: string): McpHttpResult => ({
  status: 200,
  body: { jsonrpc: "2.0", id, error: { code, message } },
});

const negotiateVersion = (requested: unknown): string => {
  if (typeof requested === "string" && (SUPPORTED_MCP_VERSIONS as readonly string[]).includes(requested)) {
    return requested;
  }
  return "2025-11-25";
};

const handleDiscover = (id: JsonRpcId): McpHttpResult =>
  rpcResult(
    id,
    {
      resultType: "complete",
      supportedVersions: [...SUPPORTED_MCP_VERSIONS],
      capabilities: SERVER_CAPABILITIES,
      serverInfo: SERVER_INFO,
    },
    MODERN_MCP_VERSION,
  );

const handleInitialize = (id: JsonRpcId, params: Record<string, unknown> | undefined): McpHttpResult => {
  const protocolVersion = negotiateVersion(params?.protocolVersion);
  return rpcResult(
    id,
    {
      protocolVersion,
      capabilities: SERVER_CAPABILITIES,
      serverInfo: SERVER_INFO,
    },
    protocolVersion,
  );
};

const handleToolCall = async (
  id: JsonRpcId,
  params: Record<string, unknown> | undefined,
  ctx: { readonly origin: URL; readonly requestMeta?: McpRequestMeta },
): Promise<McpHttpResult> => {
  const parsed = ToolCallParamsSchema.safeParse(params);
  if (!parsed.success) return rpcError(id, -32602, "Invalid params: tool name is required.");

  const execution = await executeMcpTool({
    name: parsed.data.name,
    args: parsed.data.arguments,
    origin: ctx.origin,
    requestMeta: ctx.requestMeta,
  });
  if (!execution.ok) {
    if (execution.unknownTool) return rpcError(id, -32602, execution.message);
    return rpcResult(id, {
      content: [{ type: "text", text: execution.message }],
      isError: true,
    });
  }

  return rpcResult(id, {
    content: [{ type: "text", text: JSON.stringify(execution.data, null, 2) }],
    structuredContent: execution.data,
    isError: false,
  });
};

const dispatchMethod = (
  id: JsonRpcId,
  request: { readonly method: string; readonly params?: Record<string, unknown> },
  ctx: { readonly origin: URL; readonly requestMeta?: McpRequestMeta },
): Promise<McpHttpResult> | McpHttpResult => {
  switch (request.method) {
    case "server/discover":
      return handleDiscover(id);
    case "initialize":
      return handleInitialize(id, request.params);
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: MCP_TOOL_DEFINITIONS });
    case "tools/call":
      return handleToolCall(id, request.params, ctx);
    default:
      return rpcError(id, -32601, `Method not found: ${request.method}`);
  }
};

export const handleMcpJsonRpc = async (
  payload: unknown,
  origin: URL,
  httpRequest?: Request,
): Promise<McpHttpResult> => {
  const parsed = JsonRpcRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } } };
  }

  const { id, method, params } = parsed.data;
  if (id === undefined) return { status: 202, body: null };

  const rpcMeta =
    params?._meta && typeof params._meta === "object" ? (params._meta as Record<string, unknown>) : undefined;
  const requestMeta = extractRequestMeta(httpRequest, rpcMeta);
  return dispatchMethod(id, { method, params }, { origin, requestMeta });
};
