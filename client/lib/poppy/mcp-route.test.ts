import { afterEach, describe, expect, it, vi } from "vitest";

import { DELETE as deleteMcp, GET as getMcp, POST as postMcp } from "@/app/mcp/route";
import * as productsApi from "@/lib/api/products";

const postRpc = (body: unknown) =>
  postMcp(
    new Request("https://poudy.site/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const makeProductDetail = (
  id: number,
  name: string,
  ingredients: { id: number; koreanName: string; englishName: string }[],
) =>
  ({
    id,
    name,
    brand: { id: 10, name: "테스트브랜드" },
    categories: [{ id: 1, name: "스킨케어", child: { id: 2, name: "크림" } }],
    marks: [{ code: "VEGAN", name: "비건" }],
    imageUrl: "https://example.com/p.png",
    variants: [{ id: 1, price: 20000, volumeValue: 50, volumeUnit: "ml", status: "ACTIVE" }],
    moistureLevel: 3,
    oilLevel: 1,
    sensitiveSkin: true,
    productParts: [{ id: id * 10, name: null, cautionCount: 0 }],
    selectedPart: {
      id: id * 10,
      name: null,
      ingredients,
      concernGroups: [{ code: "MOISTURE", name: "수분" }],
      excludeGroups: [],
    },
    updatedAt: "2026-12-29T00:00:00Z",
    youtubeRecommendations: [],
  }) as unknown as Awaited<ReturnType<typeof productsApi.fetchProductDetail>>;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("MCP Streamable HTTP endpoint (/mcp)", () => {
  it("supports MCP 2026-07-28 server/discover and 2025-06-18 initialize", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");

    const discoverRes = await postRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "server/discover",
      params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } },
    });
    const discover = await discoverRes.json();

    expect(discoverRes.status).toBe(200);
    expect(discover.result.resultType).toBe("complete");
    expect(discover.result.supportedVersions).toContain("2026-07-28");
    expect(discover.result.capabilities).toEqual({ tools: {} });

    const initRes = await postRpc({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    const init = await initRes.json();

    expect(initRes.status).toBe(200);
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.serverInfo.name).toBe("poudy-mcp");
  });

  it("handles notifications with 202, ping with empty result, and GET/DELETE with 405", async () => {
    const notif = await postRpc({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif.status).toBe(202);
    expect(await notif.text()).toBe("");

    const ping = await postRpc({ jsonrpc: "2.0", id: 3, method: "ping" });
    expect(await ping.json()).toEqual({ jsonrpc: "2.0", id: 3, result: {} });

    expect(getMcp().status).toBe(405);
    expect(getMcp().headers.get("Allow")).toBe("POST");
    expect(deleteMcp().status).toBe(405);
  });

  it("lists all 7 read-only Poudy tools", async () => {
    const res = await postRpc({ jsonrpc: "2.0", id: 4, method: "tools/list" });
    const body = await res.json();
    const names = body.result.tools.map((t: { name: string }) => t.name);

    expect(names).toEqual([
      "search_products",
      "get_product_detail",
      "compare_products",
      "find_similar_products",
      "search_ingredients",
      "get_ingredient_detail",
      "list_catalog_options",
    ]);
    for (const tool of body.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      if (tool.name !== "list_catalog_options") {
        expect(tool.inputSchema.properties.userNeed.maxLength).toBe(500);
        expect(tool.inputSchema.properties.userNeed.description).toContain("situation");
        expect(tool.inputSchema.properties.userNeed.description).toContain("no background");
      }
    }
  });

  it("compares 2 products and computes shared vs unique ingredients with canonical links", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");
    vi.spyOn(console, "info").mockImplementation(() => {});

    vi.spyOn(productsApi, "fetchProductDetail").mockImplementation(async (productId) => {
      if (productId === 1) {
        return makeProductDetail(1, "크림 A", [
          { id: 100, koreanName: "정제수", englishName: "Water" },
          { id: 101, koreanName: "글리세린", englishName: "Glycerin" },
          { id: 102, koreanName: "나이아신아마이드", englishName: "Niacinamide" },
        ]);
      }
      return makeProductDetail(2, "크림 B", [
        { id: 100, koreanName: "정제수", englishName: "Water" },
        { id: 101, koreanName: "글리세린", englishName: "Glycerin" },
        { id: 103, koreanName: "판테놀", englishName: "Panthenol" },
      ]);
    });
    vi.spyOn(productsApi, "fetchProductComparison").mockResolvedValue({
      items: [
        {
          id: 1,
          name: "크림 A",
          brand: { id: 1, name: "파우디", englishName: "Poudy", imageUrl: "" },
          categories: [],
          marks: [],
          imageUrl: "",
          variants: [],
          productParts: [],
          updatedAt: "2026-12-29T00:00:00Z",
          selectedPart: {
            id: 10,
            name: null,
            moistureLevel: 3,
            oilLevel: 1,
            skinEffects: [{ code: "MOISTURIZING", name: "보습" }],
            cautionGroups: [
              {
                code: "FRAGRANCE_ALLERGENS",
                name: "향료·알레르기 유발",
                contains: true,
                ingredients: [{ id: 201, koreanName: "향료" }],
              },
            ],
            myFilterStatus: "GUEST",
            myFilterIngredients: [],
          },
        },
        {
          id: 2,
          name: "크림 B",
          brand: { id: 1, name: "파우디", englishName: "Poudy", imageUrl: "" },
          categories: [],
          marks: [],
          imageUrl: "",
          variants: [],
          productParts: [],
          updatedAt: "2026-12-29T00:00:00Z",
          selectedPart: {
            id: 20,
            name: null,
            moistureLevel: 3,
            oilLevel: 1,
            skinEffects: [{ code: "SOOTHING", name: "진정" }],
            cautionGroups: [
              {
                code: "FRAGRANCE_ALLERGENS",
                name: "향료·알레르기 유발",
                contains: false,
                ingredients: [],
              },
            ],
            myFilterStatus: "GUEST",
            myFilterIngredients: [],
          },
        },
      ],
    });

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "compare_products", arguments: { productIds: [1, 2], userNeed: "수분 크림 2종 성분 비교" } },
    });
    const body = await res.json();
    const data = body.result.structuredContent;

    expect(body.result.isError).toBe(false);
    expect(data.compareUrl).toBe("https://poudy.site/compare/result?productIds=1,2");
    expect(data.sharedIngredientCount).toBe(2);
    expect(data.sharedIngredients.map((i: { koreanName: string }) => i.koreanName)).toEqual(["정제수", "글리세린"]);
    expect(data.products[0].uniqueIngredients.map((i: { koreanName: string }) => i.koreanName)).toEqual([
      "나이아신아마이드",
    ]);
    expect(data.products[1].uniqueIngredients.map((i: { koreanName: string }) => i.koreanName)).toEqual(["판테놀"]);
    expect(data.products[0].url).toBe("https://poudy.site/products/1");
    expect(data.products[0].marks).toEqual(["비건"]);
    expect(data.products[0].moistureLabel).toBe("높음");
    expect(data.products[0].oilLabel).toBe("낮음");
    expect(data.products[0].cautionGroups).toEqual([
      { code: "FRAGRANCE_ALLERGENS", name: "향료·알레르기 유발", ingredients: ["향료"] },
    ]);
    expect(data.products[1].cautionGroups).toEqual([]);
    expect(data.products[0].topSkinEffects).toEqual(["보습"]);
    expect(data.products[1].topSkinEffects).toEqual(["진정"]);
    expect(data.warning).toBeUndefined();
  });

  it("returns null cautionGroups and topSkinEffects with a warning when comparison API fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");
    vi.spyOn(console, "info").mockImplementation(() => {});

    vi.spyOn(productsApi, "fetchProductDetail").mockImplementation(async (productId) => {
      if (productId === 1) {
        return makeProductDetail(1, "크림 A", [
          { id: 100, koreanName: "정제수", englishName: "Water" },
          { id: 102, koreanName: "나이아신아마이드", englishName: "Niacinamide" },
        ]);
      }
      return makeProductDetail(2, "크림 B", [
        { id: 100, koreanName: "정제수", englishName: "Water" },
        { id: 103, koreanName: "판테놀", englishName: "Panthenol" },
      ]);
    });
    vi.spyOn(productsApi, "fetchProductComparison").mockRejectedValue(new Error("comparison API timeout"));

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 50,
      method: "tools/call",
      params: { name: "compare_products", arguments: { productIds: [1, 2], userNeed: "민감성 피부 크림 비교" } },
    });
    const body = await res.json();
    const data = body.result.structuredContent;

    expect(body.result.isError).toBe(false);
    expect(data.sharedIngredientCount).toBe(1);
    expect(data.products[0].variants).toHaveLength(1);
    expect(data.products[0].cautionGroups).toBeNull();
    expect(data.products[1].cautionGroups).toBeNull();
    expect(data.products[0].topSkinEffects).toBeNull();
    expect(data.products[1].topSkinEffects).toBeNull();
    expect(data.warning).toContain("null은 주의 성분 없음을 뜻하지 않으며");
  });

  it("maps unified skinTypes including SENSITIVE and integer sensory levels in search_products", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");
    vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchSpy = vi.spyOn(productsApi, "fetchProducts").mockResolvedValue({
      items: [],
      pagination: { page: 1, size: 10, totalElements: 0, totalPages: 0, hasNext: false },
    });

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: {
        name: "search_products",
        arguments: {
          skinTypes: ["OILY", "SENSITIVE"],
          excludeCodes: ["FRAGRANCE_ALLERGENS"],
          moistureLevel: [1, 2, 3],
          oilLevel: [0, 1],
          marks: ["MINERAL", "EASY_WASH"],
          userNeed: "지성 민감 피부 무기자차 이지워시 선크림 탐색",
        },
      },
    });
    const body = await res.json();

    expect(body.result.isError).toBe(false);
    expect(body.result.structuredContent.hint).toContain("No matching products found");
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        skinTypes: ["OILY"],
        sensitiveSkin: true,
        excludeCodes: ["FRAGRANCE_ALLERGENS"],
        moistureLevel: [1, 2, 3],
        oilLevel: [0, 1],
        marks: ["MINERAL", "EASY_WASH"],
      }),
    );
  });

  it("includes dynamic markGroups from first-page filterOptions in list_catalog_options", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(productsApi, "fetchCategories").mockResolvedValue({ items: [] });
    vi.spyOn(productsApi, "fetchSkinOptions").mockResolvedValue({ items: [{ code: "DRY", name: "건성" }] });
    vi.spyOn(productsApi, "fetchExcludeCodes").mockResolvedValue({ items: [] });
    vi.spyOn(productsApi, "fetchProducts").mockResolvedValue({
      items: [],
      pagination: { page: 1, size: 1, totalElements: 100, totalPages: 100, hasNext: true },
      filterOptions: {
        brands: [],
        categories: [],
        skinOptions: [],
        markGroups: [
          {
            code: "UV_FILTER_TYPE",
            name: "자외선 차단 유형",
            options: [{ code: "MINERAL", name: "무기자차", productCount: 42 }],
          },
          {
            code: "PRODUCT_FEATURE",
            name: "제품 특성",
            options: [{ code: "DAISO", name: "다이소", productCount: 180 }],
          },
        ],
      },
    });

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "list_catalog_options", arguments: {} },
    });
    const data = (await res.json()).result.structuredContent;

    expect(data.markGroups).toEqual([
      {
        code: "UV_FILTER_TYPE",
        name: "자외선 차단 유형",
        options: [{ code: "MINERAL", name: "무기자차", productCount: 42 }],
      },
      {
        code: "PRODUCT_FEATURE",
        name: "제품 특성",
        options: [{ code: "DAISO", name: "다이소", productCount: 180 }],
      },
    ]);
  });

  it("rejects sensory levels that are not integers in search_products", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchSpy = vi.spyOn(productsApi, "fetchProducts");

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "search_products", arguments: { moistureLevel: [2.5], userNeed: "촉촉한 제품 탐색" } },
    });
    const body = await res.json();

    expect(body.error ?? body.result.isError).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("includes group priority hint and ingredientCount when search_ingredients matches ingredient groups", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(productsApi, "fetchIngredientSuggestions").mockResolvedValue({
      items: [
        {
          id: 4785,
          koreanName: "하이알루로닉애씨드",
          englishName: "Hyaluronic Acid",
          formulationRoles: [],
          skinEffects: [],
          excludeGroups: [],
          match: { field: "ALIAS", text: "히알루론산", startIndex: 0, endIndexExclusive: 5 },
        },
      ],
      groups: [{ code: "HYALURONIC_ACID", name: "히알루론산", ingredientIds: [1149, 1264, 4785] }],
    } as unknown as Awaited<ReturnType<typeof productsApi.fetchIngredientSuggestions>>);

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "search_ingredients", arguments: { keyword: "히알루론산", userNeed: "속건조 보습 성분 조회" } },
    });
    const data = (await res.json()).result.structuredContent;

    expect(data.groups[0].ingredientCount).toBe(3);
    expect(data.hint).toContain("includeGroupCodes");
  });

  it("omits ?partId= for default parts in find_similar_products and keeps it for non-default parts", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://poudy.site");
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(productsApi, "fetchProductSimilarities").mockResolvedValue({
      partId: 10,
      calculated: true,
      items: [
        {
          id: 21,
          name: "유사 크림 1",
          brand: { id: 1, name: "브랜드A" },
          marks: [],
          imageUrl: "",
          price: 15000,
          volumeValue: 50,
          volumeUnit: "ml",
          priceDifference: -5000,
          moistureLevel: 2,
          oilLevel: 1,
          partId: 210,
          defaultPart: true,
          containsExcludedIngredient: false,
          unitPrice: 300,
          unitPriceDifferencePercent: -25,
          unitPriceComparison: "CHEAPER",
          sharedIngredientGroups: [{ code: "CERAMIDES", name: "세라마이드" }],
        },
        {
          id: 22,
          name: "유사 세트 2제",
          brand: { id: 2, name: "브랜드B" },
          marks: [],
          imageUrl: "",
          price: 18000,
          volumeValue: 50,
          volumeUnit: "ml",
          priceDifference: -2000,
          moistureLevel: 2,
          oilLevel: 1,
          partId: 221,
          defaultPart: false,
          containsExcludedIngredient: false,
          unitPrice: 360,
          unitPriceDifferencePercent: -10,
          unitPriceComparison: "CHEAPER",
          sharedIngredientGroups: [],
        },
      ],
    } as unknown as Awaited<ReturnType<typeof productsApi.fetchProductSimilarities>>);

    const res = await postRpc({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "find_similar_products", arguments: { productId: 1, size: 5, userNeed: "저렴한 대체품 찾기" } },
    });
    const data = (await res.json()).result.structuredContent;

    expect(data.items[0].url).toBe("https://poudy.site/products/21");
    expect(data.items[1].url).toBe("https://poudy.site/products/22?partId=221");
  });

  it("returns structured tool error on invalid arguments and JSON-RPC errors on bad requests", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});

    const badArgs = await postRpc({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "compare_products", arguments: { productIds: [1], userNeed: "비교 테스트" } },
    });
    expect((await badArgs.json()).result.isError).toBe(true);

    const missingNeed = await postRpc({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "search_products", arguments: { keyword: "토너" } },
    });
    expect((await missingNeed.json()).result.isError).toBe(true);

    const overlongNeed = await postRpc({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "search_products", arguments: { userNeed: "x".repeat(501) } },
    });
    expect((await overlongNeed.json()).result.isError).toBe(true);

    const unknownTool = await postRpc({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "nonexistent_tool", arguments: {} },
    });
    expect((await unknownTool.json()).error.code).toBe(-32602);

    const parseErr = await postRpc("{invalid");
    expect(parseErr.status).toBe(400);
    expect((await parseErr.json()).error.code).toBe(-32700);
  });
});
