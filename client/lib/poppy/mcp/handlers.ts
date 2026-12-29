import { ProductSimilaritySort, SkinType } from "@poudy/api/api.zod";
import { z } from "zod";

import { capturePoppyEvent, extractMcpTelemetryProperties } from "../telemetry";

import {
  formatCatalogOptions,
  formatIngredientDetail,
  formatIngredientSearch,
  formatProductComparison,
  formatProductDetail,
  formatSearchProducts,
  formatSimilarProducts,
} from "./formatters";

import { ApiError } from "@/lib/api/client";
import {
  fetchBrands,
  fetchCategories,
  fetchExcludeCodes,
  fetchIngredientDetail,
  fetchIngredientSuggestions,
  fetchProductComparison,
  fetchProductDetail,
  fetchProducts,
  fetchProductSimilarities,
  fetchSkinOptions,
} from "@/lib/api/products";
import { EMPTY_FILTER, isExcludeCode, SORTS, type Filter } from "@/lib/domain/filter";

const PositiveInt = z.number().int().positive();
const IdList = z.array(PositiveInt).max(20).optional();
const CodeList = z.array(z.string().trim().min(1)).max(20).optional();

const SearchProductsSchema = z.object({
  keyword: z.string().trim().min(1).max(100).optional(),
  categoryIds: IdList,
  brandIds: IdList,
  skinTypes: z.array(SkinType).max(3).optional(),
  sensitiveSkin: z.boolean().optional(),
  includeIngredientIds: IdList,
  excludeIngredientIds: IdList,
  excludeCodes: CodeList,
  includeGroupCodes: CodeList,
  excludeGroupCodes: CodeList,
  moistureLevel: z.array(z.number().int().min(0).max(3)).max(4).optional(),
  oilLevel: z.array(z.number().int().min(0).max(3)).max(4).optional(),
  sort: z.enum(SORTS).optional(),
  page: PositiveInt.optional(),
  size: z.number().int().min(1).max(20).optional(),
});

const ProductDetailSchema = z.object({
  productId: PositiveInt,
  partId: PositiveInt.optional(),
});

const CompareProductsSchema = z.object({
  products: z
    .array(z.object({ productId: PositiveInt, partId: PositiveInt.optional() }))
    .min(2)
    .max(3),
});

const SimilarProductsSchema = z.object({
  productId: PositiveInt,
  partId: PositiveInt.optional(),
  size: z.number().int().min(1).max(10).optional(),
  sort: ProductSimilaritySort.optional(),
});

const SearchIngredientsSchema = z.object({
  keyword: z.string().trim().min(1).max(100),
});

const IngredientDetailSchema = z.object({
  ingredientId: PositiveInt,
  productSize: z.number().int().min(0).max(10).optional(),
});

const CatalogOptionsSchema = z.object({
  includeBrands: z.boolean().optional(),
});

const buildSearchFilter = (input: z.infer<typeof SearchProductsSchema>): Filter => ({
  ...EMPTY_FILTER,
  ...(input.keyword ? { keyword: input.keyword } : {}),
  categoryIds: input.categoryIds ?? [],
  brandIds: input.brandIds ?? [],
  skinTypes: input.skinTypes ?? [],
  sensitiveSkin: input.sensitiveSkin ?? false,
  includeIngredientIds: input.includeIngredientIds ?? [],
  excludeIngredientIds: input.excludeIngredientIds ?? [],
  excludeCodes: (input.excludeCodes ?? []).filter(isExcludeCode),
  includeGroupCodes: input.includeGroupCodes ?? [],
  excludeGroupCodes: input.excludeGroupCodes ?? [],
  moistureLevel: input.moistureLevel ?? [],
  oilLevel: input.oilLevel ?? [],
  sort: input.sort ?? EMPTY_FILTER.sort,
  page: input.page ?? 1,
  size: input.size ?? 10,
});

const handleSearchProducts = async (args: unknown, origin: URL) => {
  const input = SearchProductsSchema.parse(args ?? {});
  const page = await fetchProducts(buildSearchFilter(input));
  return formatSearchProducts(page, origin);
};

const handleProductDetail = async (args: unknown, origin: URL) => {
  const { productId, partId } = ProductDetailSchema.parse(args);
  const detail = await fetchProductDetail(productId, partId);
  return formatProductDetail(detail, origin, partId);
};

const handleCompareProducts = async (args: unknown, origin: URL) => {
  const { products } = CompareProductsSchema.parse(args);
  const [details, comparison] = await Promise.all([
    Promise.all(products.map(({ productId, partId }) => fetchProductDetail(productId, partId))),
    fetchProductComparison(products).catch(() => ({ items: [] })),
  ]);
  const comparisonById = new Map(comparison.items.map((item) => [item.id, item]));
  const entries = details.map((detail, idx) => ({
    detail,
    comparison: comparisonById.get(detail.id),
    requestedPartId: products[idx]?.partId,
  }));
  return formatProductComparison(entries, origin);
};

const handleSimilarProducts = async (args: unknown, origin: URL) => {
  const { productId, partId, size, sort } = SimilarProductsSchema.parse(args);
  const response = await fetchProductSimilarities(productId, partId, {
    size: size ?? 5,
    sort: sort ?? "SIMILARITY",
  });
  return formatSimilarProducts(productId, response, origin);
};

const handleSearchIngredients = async (args: unknown, origin: URL) => {
  const { keyword } = SearchIngredientsSchema.parse(args);
  const response = await fetchIngredientSuggestions(keyword);
  return formatIngredientSearch(response, origin);
};

const handleIngredientDetail = async (args: unknown, origin: URL) => {
  const { ingredientId, productSize } = IngredientDetailSchema.parse(args);
  const detail = await fetchIngredientDetail(ingredientId, productSize ?? 5);
  return formatIngredientDetail(detail, origin);
};

const handleCatalogOptions = async (args: unknown, origin: URL) => {
  const { includeBrands } = CatalogOptionsSchema.parse(args ?? {});
  const [categories, skinOptions, excludeCodes, brands] = await Promise.all([
    fetchCategories(),
    fetchSkinOptions(),
    fetchExcludeCodes(),
    includeBrands ? fetchBrands() : Promise.resolve(undefined),
  ]);
  return formatCatalogOptions({ categories, skinOptions, excludeCodes, brands }, origin);
};

type ToolHandler = (args: unknown, origin: URL) => Promise<Record<string, unknown>>;

const TOOL_HANDLERS: Readonly<Record<string, ToolHandler>> = {
  search_products: handleSearchProducts,
  get_product_detail: handleProductDetail,
  compare_products: handleCompareProducts,
  find_similar_products: handleSimilarProducts,
  search_ingredients: handleSearchIngredients,
  get_ingredient_detail: handleIngredientDetail,
  list_catalog_options: handleCatalogOptions,
};

export type ToolExecutionResult =
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly message: string; readonly unknownTool?: boolean };

const formatToolError = (error: unknown): string => {
  if (error instanceof z.ZodError) {
    const issues = error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return `Invalid tool arguments: ${issues}`;
  }
  if (error instanceof ApiError) {
    return error.status === 404 ? "Requested resource was not found on Poudy." : `Poudy API error (${error.status}).`;
  }
  return "Failed to execute tool on Poudy.";
};

const logToolCall = (entry: {
  readonly tool: string;
  readonly ok: boolean;
  readonly durationMs: number;
  readonly argsSummary: unknown;
  readonly data?: Record<string, unknown>;
}): void => {
  const { data, ...logEntry } = entry;
  console.info(JSON.stringify({ kind: "poppy_mcp_tool_call", ...logEntry }));
  capturePoppyEvent("poppy_mcp_tool_called", {
    source: "poppy_mcp",
    tool: entry.tool,
    ok: entry.ok,
    duration_ms: entry.durationMs,
    ...extractMcpTelemetryProperties(entry.argsSummary, data),
  });
};

export const executeMcpTool = async (name: string, args: unknown, origin: URL): Promise<ToolExecutionResult> => {
  const handler = TOOL_HANDLERS[name];
  if (!handler) return { ok: false, message: `Unknown tool: ${name}`, unknownTool: true };

  const startedAt = Date.now();
  try {
    const data = await handler(args, origin);
    logToolCall({ tool: name, ok: true, durationMs: Date.now() - startedAt, argsSummary: args ?? null, data });
    return { ok: true, data };
  } catch (error) {
    logToolCall({ tool: name, ok: false, durationMs: Date.now() - startedAt, argsSummary: args ?? null });
    return { ok: false, message: formatToolError(error) };
  }
};
