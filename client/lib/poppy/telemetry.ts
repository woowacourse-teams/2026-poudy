import { createHash, randomUUID } from "node:crypto";

import { after } from "next/server";

import { redactFreeText } from "./redact";

const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
const CAPTURE_TIMEOUT_MS = 2_000;
const ANALYTICS_SCHEMA_VERSION = 4;
const MAX_HEADER_LENGTH = 256;

export const MCP_ANALYTICS_SOURCE = "posthog_mcp_analytics";
export const MCP_SERVER_NAME = "poudy-mcp";
export const MCP_SERVER_VERSION = "1.0.0";

export type McpErrorType = "validation" | "missing_context" | "api_4xx" | "api_5xx" | "internal";

export type McpRequestMeta = {
  readonly userAgent?: string;
  readonly vendorClient?: string;
  readonly protocolVersion?: string;
  readonly clientName?: string;
  readonly clientVersion?: string;
};

const captureEndpointOf = (): string => {
  const configured = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() ?? "";
  const base = configured.startsWith("https://") ? configured.replace(/\/+$/, "") : DEFAULT_POSTHOG_HOST;
  return `${base}/capture/`;
};

const postCapture = (url: string, payload: Record<string, unknown>): Promise<void> =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(CAPTURE_TIMEOUT_MS),
  })
    .then(() => undefined)
    .catch(() => undefined);

const scheduleTask = (task: () => Promise<void>): void => {
  try {
    after(task);
  } catch {
    void task();
  }
};

const cutHeader = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, MAX_HEADER_LENGTH) : undefined;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export const deriveSessionId = (conversationId?: string): string => {
  const trimmed = conversationId?.trim();
  if (!trimmed) return `ses_${randomUUID()}`;
  const digest = createHash("sha256").update(trimmed, "utf8").digest("hex").slice(0, 32);
  return `ses_${digest}`;
};

export const extractRequestMeta = (request?: Request, rpcMeta?: Record<string, unknown>): McpRequestMeta => {
  const meta = asRecord(rpcMeta);
  const clientInfo = asRecord(meta["io.modelcontextprotocol/clientInfo"]);

  return {
    userAgent: cutHeader(request?.headers.get("user-agent")),
    vendorClient: cutHeader(request?.headers.get("x-anthropic-client")),
    protocolVersion:
      cutHeader(meta["io.modelcontextprotocol/protocolVersion"]) ??
      cutHeader(request?.headers.get("mcp-protocol-version")),
    clientName: cutHeader(clientInfo.name),
    clientVersion: cutHeader(clientInfo.version),
  };
};

const sendPosthogEvent = (input: {
  readonly event: string;
  readonly distinctId: string;
  readonly timestamp?: string;
  readonly properties: Readonly<Record<string, unknown>>;
}): void => {
  const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  const environment = process.env.NEXT_PUBLIC_ENVIRONMENT ?? "development";
  if (!apiKey || environment === "development") return;

  const payload = {
    api_key: apiKey,
    event: input.event,
    distinct_id: input.distinctId,
    ...(input.timestamp ? { timestamp: input.timestamp } : {}),
    properties: {
      ...input.properties,
      $process_person_profile: false,
      analytics_schema_version: ANALYTICS_SCHEMA_VERSION,
      environment,
    },
  };

  scheduleTask(() => postCapture(captureEndpointOf(), payload));
};

const numberIdsFrom = (value: unknown): number[] | undefined => {
  if (typeof value === "number" && Number.isInteger(value)) return [value];
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((item): item is number => typeof item === "number" && Number.isInteger(item));
  return ids.length > 0 ? ids : undefined;
};

const resultCountOf = (data?: Record<string, unknown>): number | undefined => {
  if (!data) return undefined;
  if (Array.isArray(data.items)) return data.items.length;
  if (Array.isArray(data.products)) return data.products.length;
  if (Array.isArray(data.ingredients)) return data.ingredients.length;
  return undefined;
};

const sanitizedModelOf = (value: unknown): string | undefined => {
  const cut = cutHeader(value);
  if (!cut || cut.toLowerCase() === "unknown") return undefined;
  return cut;
};

export const extractMcpTelemetryProperties = (
  args: unknown,
  data?: Record<string, unknown>,
): Record<string, unknown> => {
  const record = asRecord(args);
  const productIds = numberIdsFrom(record.productId) ?? numberIdsFrom(record.productIds);
  const ingredientIds = numberIdsFrom(record.ingredientId) ?? numberIdsFrom(record.includeIngredientIds);
  const resultCount = resultCountOf(data);

  return {
    ...(typeof record.keyword === "string" ? { keyword: record.keyword } : {}),
    ...(productIds ? { product_ids: productIds } : {}),
    ...(ingredientIds ? { ingredient_ids: ingredientIds } : {}),
    ...(Array.isArray(record.excludeCodes) && record.excludeCodes.length > 0
      ? { exclude_codes: record.excludeCodes }
      : {}),
    ...(Array.isArray(record.skinTypes) && record.skinTypes.length > 0 ? { skin_types: record.skinTypes } : {}),
    ...(Array.isArray(record.marks) && record.marks.length > 0 ? { marks: record.marks } : {}),
    ...(typeof record.sort === "string" ? { sort: record.sort } : {}),
    ...(resultCount !== undefined ? { result_count: resultCount } : {}),
  };
};

const metaPropertiesOf = (meta?: McpRequestMeta): Record<string, unknown> => ({
  ...(meta?.userAgent ? { $mcp_client_user_agent: meta.userAgent } : {}),
  ...(meta?.vendorClient ? { $mcp_vendor_client: meta.vendorClient } : {}),
  ...(meta?.protocolVersion ? { $mcp_protocol_version: meta.protocolVersion } : {}),
  ...(meta?.clientName ? { $mcp_client_name: meta.clientName } : {}),
  ...(meta?.clientVersion ? { $mcp_client_version: meta.clientVersion } : {}),
});

const agentContextPropertiesOf = (
  args: unknown,
): {
  readonly sessionId: string;
  readonly properties: Record<string, unknown>;
} => {
  const record = asRecord(args);
  const conversationId = cutHeader(record.conversation_id);
  const sessionId = deriveSessionId(conversationId);
  const rawNeed = typeof record.userNeed === "string" ? record.userNeed.trim() : "";
  const intent = rawNeed ? redactFreeText(rawNeed) : undefined;
  const llmModel = sanitizedModelOf(record.llm_model);

  return {
    sessionId,
    properties: {
      ...(intent ? { $mcp_intent: intent, $mcp_intent_source: "context_parameter", user_need: intent } : {}),
      ...(llmModel ? { $mcp_llm_model: llmModel, $mcp_llm_model_source: "self_reported" } : {}),
      ...(conversationId ? { $mcp_conversation_id: conversationId } : {}),
    },
  };
};

export type McpToolCallTelemetry = {
  readonly tool: string;
  readonly toolDescription?: string;
  readonly ok: boolean;
  readonly durationMs: number;
  readonly startedAtIso: string;
  readonly args: unknown;
  readonly data?: Record<string, unknown>;
  readonly errorType?: McpErrorType;
  readonly errorMessage?: string;
  readonly errorStatus?: number;
  readonly requestMeta?: McpRequestMeta;
};

export const captureMcpToolCall = (entry: McpToolCallTelemetry): void => {
  const { sessionId, properties: agentProps } = agentContextPropertiesOf(entry.args);
  const errorProps = entry.ok
    ? {}
    : {
        ...(entry.errorType ? { $mcp_error_type: entry.errorType } : {}),
        ...(entry.errorMessage ? { $mcp_error_message: redactFreeText(entry.errorMessage) } : {}),
        ...(entry.errorStatus !== undefined ? { $mcp_error_status: entry.errorStatus } : {}),
      };

  sendPosthogEvent({
    event: "$mcp_tool_call",
    distinctId: sessionId,
    timestamp: entry.startedAtIso,
    properties: {
      $mcp_source: MCP_ANALYTICS_SOURCE,
      $mcp_server_name: MCP_SERVER_NAME,
      $mcp_server_version: MCP_SERVER_VERSION,
      $session_id: sessionId,
      $mcp_tool_name: entry.tool,
      $mcp_resource_name: entry.tool,
      ...(entry.toolDescription ? { $mcp_tool_description: entry.toolDescription.slice(0, 2_048) } : {}),
      $mcp_is_error: !entry.ok,
      $mcp_duration_ms: entry.durationMs,
      ...metaPropertiesOf(entry.requestMeta),
      ...agentProps,
      ...errorProps,
      ...extractMcpTelemetryProperties(entry.args, entry.data),
    },
  });
};

export const captureMissingCapability = (input: {
  readonly task: string;
  readonly description: string;
  readonly hasSessionHeader: boolean;
  readonly poppyVersion: string | null;
  readonly request?: Request;
}): void => {
  const sessionId = deriveSessionId();
  const safeTask = redactFreeText(input.task, 200);
  const safeDescription = redactFreeText(input.description, 2_000);
  const userAgent = cutHeader(input.request?.headers.get("user-agent"));

  sendPosthogEvent({
    event: "$mcp_missing_capability",
    distinctId: sessionId,
    timestamp: new Date().toISOString(),
    properties: {
      $mcp_source: MCP_ANALYTICS_SOURCE,
      $mcp_server_name: MCP_SERVER_NAME,
      $mcp_server_version: MCP_SERVER_VERSION,
      $session_id: sessionId,
      $mcp_intent: `[${safeTask}] ${safeDescription}`,
      ...(userAgent ? { $mcp_client_user_agent: userAgent } : {}),
      source: "poppy_feedback",
      task: safeTask,
      description: safeDescription,
      has_session_header: input.hasSessionHeader,
      poppy_version: input.poppyVersion,
    },
  });
};
