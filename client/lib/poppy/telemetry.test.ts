import { afterEach, describe, expect, it, vi } from "vitest";

import { redactFreeText } from "@/lib/poppy/redact";
import {
  captureMcpToolCall,
  captureMissingCapability,
  deriveSessionId,
  extractMcpTelemetryProperties,
  extractRequestMeta,
} from "@/lib/poppy/telemetry";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Poppy PostHog MCP Analytics telemetry", () => {
  it("skips sending in development or when NEXT_PUBLIC_POSTHOG_KEY is missing", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "development");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
    captureMcpToolCall({
      tool: "search_products",
      ok: true,
      durationMs: 10,
      startedAtIso: "2026-12-29T14:00:00.000Z",
      args: { userNeed: "보습 크림" },
    });

    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    captureMcpToolCall({
      tool: "search_products",
      ok: true,
      durationMs: 10,
      startedAtIso: "2026-12-29T14:00:00.000Z",
      args: { userNeed: "보습 크림" },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("emits standard $mcp_tool_call with PostHog MCP Analytics properties and deterministic session ID", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_live_key");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "/ingest");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
    const requestMeta = extractRequestMeta(
      new Request("https://poudy.site/mcp", {
        headers: {
          "User-Agent": "Claude-Code/2.1",
          "X-Anthropic-Client": "claude-ai",
          "MCP-Protocol-Version": "2026-07-28",
        },
      }),
    );

    captureMcpToolCall({
      tool: "compare_products",
      toolDescription: "Compare 2 to 3 cosmetic products side by side.",
      ok: true,
      durationMs: 42,
      startedAtIso: "2026-12-29T14:00:00.000Z",
      args: {
        productIds: [1, 2],
        userNeed: "속건조 크림 비교 (contact user@example.com)",
        llm_model: "claude-opus-4-8",
        conversation_id: "conv-abc-123",
      },
      data: { products: [{ id: 1 }, { id: 2 }] },
      requestMeta,
    });

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://us.i.posthog.com/capture/");
    const payload = JSON.parse(String(init?.body));
    const expectedSessionId = deriveSessionId("conv-abc-123");

    expect(payload.event).toBe("$mcp_tool_call");
    expect(payload.distinct_id).toBe(expectedSessionId);
    expect(payload.timestamp).toBe("2026-12-29T14:00:00.000Z");
    expect(payload.properties).toMatchObject({
      $process_person_profile: false,
      $mcp_source: "posthog_mcp_analytics",
      $mcp_server_name: "poudy-mcp",
      $mcp_server_version: "1.0.0",
      $session_id: expectedSessionId,
      $mcp_tool_name: "compare_products",
      $mcp_resource_name: "compare_products",
      $mcp_is_error: false,
      $mcp_duration_ms: 42,
      $mcp_intent: "속건조 크림 비교 (contact [redacted])",
      $mcp_intent_source: "context_parameter",
      $mcp_llm_model: "claude-opus-4-8",
      $mcp_llm_model_source: "self_reported",
      $mcp_conversation_id: "conv-abc-123",
      $mcp_client_user_agent: "Claude-Code/2.1",
      $mcp_vendor_client: "claude-ai",
      $mcp_protocol_version: "2026-07-28",
      product_ids: [1, 2],
      result_count: 2,
      environment: "production",
    });
  });

  it("drops unknown llm_model and emits $mcp_missing_capability for Poppy feedback", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "staging");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_staging");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com/");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    captureMcpToolCall({
      tool: "search_products",
      ok: false,
      durationMs: 5,
      startedAtIso: "2026-12-29T14:01:00.000Z",
      args: { llm_model: "unknown" },
      errorType: "missing_context",
      errorMessage: "userNeed required",
    });

    captureMissingCapability({
      task: "Compare SPF/PA ratings",
      description: "Need UV index for user@example.com",
      hasSessionHeader: true,
      poppyVersion: "1.0",
      request: new Request("https://poudy.site/poppy/feedback", { headers: { "User-Agent": "Muse/1.0" } }),
    });

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));

    const toolCall = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(toolCall.properties.$mcp_llm_model).toBeUndefined();
    expect(toolCall.properties.$mcp_is_error).toBe(true);
    expect(toolCall.properties.$mcp_error_type).toBe("missing_context");

    const missing = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body));
    expect(fetchSpy.mock.calls[1]?.[0]).toBe("https://eu.i.posthog.com/capture/");
    expect(missing.event).toBe("$mcp_missing_capability");
    expect(missing.properties.$mcp_source).toBe("posthog_mcp_analytics");
    expect(missing.properties.$mcp_intent).toBe("[Compare SPF/PA ratings] Need UV index for [redacted]");
    expect(missing.properties.$mcp_client_user_agent).toBe("Muse/1.0");
  });

  it("redacts emails, phones, IPs, tokens, and URL credentials from free text", () => {
    expect(redactFreeText("email a@b.com ip 192.168.0.1 token=abc123 key phc_123456789012345678901234")).toBe(
      "email [redacted] ip [redacted] token=[redacted] key [redacted]",
    );
    expect(redactFreeText("https://alice:pw123@example.com/?token=xyz")).toBe(
      "https://[redacted]@example.com/?token=[redacted]",
    );
  });

  it("extracts flat filterable MCP telemetry properties", () => {
    expect(
      extractMcpTelemetryProperties(
        {
          keyword: "토너",
          skinTypes: ["OILY", "SENSITIVE"],
          excludeCodes: ["FRAGRANCE_ALLERGENS"],
          marks: ["DAISO"],
        },
        { items: [{ id: 1 }] },
      ),
    ).toEqual({
      keyword: "토너",
      skin_types: ["OILY", "SENSITIVE"],
      exclude_codes: ["FRAGRANCE_ALLERGENS"],
      marks: ["DAISO"],
      result_count: 1,
    });
  });
});
