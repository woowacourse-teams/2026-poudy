import { afterEach, describe, expect, it, vi } from "vitest";

import { capturePoppyEvent, extractMcpTelemetryProperties } from "@/lib/poppy/telemetry";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Poppy PostHog server-side telemetry", () => {
  it("skips sending in development or when NEXT_PUBLIC_POSTHOG_KEY is missing", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "development");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
    capturePoppyEvent("poppy_mcp_tool_called", { tool: "search_products" });

    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    capturePoppyEvent("poppy_mcp_tool_called", { tool: "search_products" });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends personless capture events to PostHog in production and falls back from relative /ingest host", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_live_key");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "/ingest");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    capturePoppyEvent("poppy_mcp_tool_called", {
      source: "poppy_mcp",
      tool: "compare_products",
      ok: true,
      duration_ms: 12,
      product_ids: [1, 2],
    });

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://us.i.posthog.com/capture/");
    expect(init?.method).toBe("POST");

    const payload = JSON.parse(String(init?.body));
    expect(payload).toEqual({
      api_key: "phc_live_key",
      event: "poppy_mcp_tool_called",
      distinct_id: "poppy-agent",
      properties: {
        source: "poppy_mcp",
        tool: "compare_products",
        ok: true,
        duration_ms: 12,
        product_ids: [1, 2],
        $process_person_profile: false,
        analytics_schema_version: 4,
        environment: "production",
      },
    });
  });

  it("respects custom HTTPS NEXT_PUBLIC_POSTHOG_HOST and swallows network errors", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "staging");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_staging");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com/");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));

    expect(() => capturePoppyEvent("poppy_feedback_received", { task: "t", description: "d" })).not.toThrow();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("https://eu.i.posthog.com/capture/");
  });

  it("extracts flat filterable MCP telemetry properties", () => {
    expect(extractMcpTelemetryProperties({ productIds: [10, 20] }, { products: [{ id: 10 }, { id: 20 }] })).toEqual({
      product_ids: [10, 20],
      result_count: 2,
    });

    expect(
      extractMcpTelemetryProperties(
        {
          keyword: "토너",
          skinTypes: ["OILY", "SENSITIVE"],
          excludeCodes: ["FRAGRANCE_ALLERGENS"],
          sort: "UNIT_PRICE_ASC",
          userNeed: "  겨울철 속건조 화장 들뜸 완화  ",
        },
        { items: [{ id: 1 }] },
      ),
    ).toEqual({
      keyword: "토너",
      user_need: "겨울철 속건조 화장 들뜸 완화",
      skin_types: ["OILY", "SENSITIVE"],
      exclude_codes: ["FRAGRANCE_ALLERGENS"],
      sort: "UNIT_PRICE_ASC",
      result_count: 1,
    });
  });
});
