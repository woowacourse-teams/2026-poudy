import { ExcludeCode, ProductSimilaritySort, SkinChoice } from "@poudy/api/api.zod";
import { z } from "zod";

import { captureMcpToolCall, type McpErrorType, type McpRequestMeta } from "../telemetry";

import { MCP_TOOL_DESCRIPTIONS } from "./definitions";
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
import { EMPTY_FILTER, SENSITIVE, SORTS, type Filter } from "@/lib/domain/filter";

const PositiveInt = z.number().int().positive();
const IdList = z.array(PositiveInt).max(20).optional();
const CodeList = z.array(z.string().trim().min(1)).max(20).optional();
const SensoryLevel = z.number().int().min(0).max(3);

const AgentContextFields = {
  userNeed: z.string().trim().min(1).max(200),
  llm_model: z.string().trim().max(128).optional(),
  conversation_id: z.string().trim().max(128).optional(),
};

const SearchProductsSchema = z.object({
  keyword: z.string().trim().min(1).max(100).optional(),
  categoryIds: IdList,
  skinTypes: z.array(SkinChoice).max(4).optional(),
  includeIngredientIds: IdList,
  excludeIngredientIds: IdList,
  excludeCodes: z.array(ExcludeCode).max(6).optional(),
  includeGroupCodes: CodeList,
  excludeGroupCodes: CodeList,
  moistureLevel: z.array(SensoryLevel).max(4).optional(),
  oilLevel: z.array(SensoryLevel).max(4).optional(),
  marks: CodeList,
  sort: z.enum(SORTS).optional(),
  page: PositiveInt.optional(),
  size: z.number().int().min(1).max(20).optional(),
  ...AgentContextFields,
});

const ProductDetailSchema = z.object({ productId: PositiveInt, ...AgentContextFields });
const CompareProductsSchema = z.object({ productIds: z.array(PositiveInt).min(2).max(3), ...AgentContextFields });
const SimilarProductsSchema = z.object({
  productId: PositiveInt,
  size: z.number().int().min(1).max(10).optional(),
  sort: ProductSimilaritySort.optional(),
  ...AgentContextFields,
});
const SearchIngredientsSchema = z.object({ keyword: z.string().trim().min(1).max(100), ...AgentContextFields });
const IngredientDetailSchema = z.object({
  ingredientId: PositiveInt,
  productSize: z.number().int().min(0).max(10).optional(),
  ...AgentContextFields,
});

const buildSearchFilter = (input: z.infer<typeof SearchProductsSchema>): Filter => {
  const choices = input.skinTypes ?? [];
  return {
    ...EMPTY_FILTER,
    ...(input.keyword ? { keyword: input.keyword } : {}),
    categoryIds: input.categoryIds ?? [],
    skinTypes: choices.filter((choice) => choice !== SENSITIVE),
    sensitiveSkin: choices.includes(SENSITIVE),
    includeIngredientIds: input.includeIngredientIds ?? [],
    excludeIngredientIds: input.excludeIngredientIds ?? [],
    excludeCodes: input.excludeCodes ?? [],
    includeGroupCodes: input.includeGroupCodes ?? [],
    excludeGroupCodes: input.excludeGroupCodes ?? [],
    moistureLevel: input.moistureLevel ?? [],
    oilLevel: input.oilLevel ?? [],
    marks: input.marks ?? [],
    sort: input.sort ?? EMPTY_FILTER.sort,
    page: input.page ?? 1,
    size: input.size ?? 10,
  };
};

const handleSearchProducts = async (args: unknown, origin: URL) => {
  const input = SearchProductsSchema.parse(args ?? {});
  const page = await fetchProducts(buildSearchFilter(input));
  return formatSearchProducts(page, origin);
};

const handleProductDetail = async (args: unknown, origin: URL) => {
  const { productId } = ProductDetailSchema.parse(args);
  const detail = await fetchProductDetail(productId);
  return formatProductDetail(detail, origin);
};

const handleCompareProducts = async (args: unknown, origin: URL) => {
  const { productIds } = CompareProductsSchema.parse(args);
  const selections = productIds.map((productId) => ({ productId }));
  const [details, comparison] = await Promise.all([
    Promise.all(productIds.map((productId) => fetchProductDetail(productId))),
    fetchProductComparison(selections).catch(() => ({ items: [] })),
  ]);
  const comparisonById = new Map(comparison.items.map((item) => [item.id, item]));
  const entries = details.map((detail) => ({ detail, comparison: comparisonById.get(detail.id) }));
  return formatProductComparison(entries, origin);
};

const handleSimilarProducts = async (args: unknown, origin: URL) => {
  const { productId, size, sort } = SimilarProductsSchema.parse(args);
  const response = await fetchProductSimilarities(productId, undefined, {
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

const handleCatalogOptions = async (_args: unknown, origin: URL) => {
  const [categories, skinOptions, excludeCodes, firstPage] = await Promise.all([
    fetchCategories(),
    fetchSkinOptions(),
    fetchExcludeCodes(),
    fetchProducts({ ...EMPTY_FILTER, page: 1, size: 1 }).catch(() => null),
  ]);
  const markGroups = firstPage?.filterOptions?.markGroups ?? [];
  return formatCatalogOptions({ categories, skinOptions, excludeCodes, markGroups }, origin);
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

const classifyError = (error: unknown): { readonly type: McpErrorType; readonly status?: number } => {
  if (error instanceof z.ZodError) {
    const missingNeed = error.issues.every((issue) => issue.path[0] === "userNeed");
    return { type: missingNeed ? "missing_context" : "validation" };
  }
  if (error instanceof ApiError) {
    return { type: error.status >= 500 ? "api_5xx" : "api_4xx", status: error.status };
  }
  return { type: "internal" };
};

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

type ToolInvocationContext = {
  readonly name: string;
  readonly args: unknown;
  readonly startedAt: number;
  readonly startedAtIso: string;
  readonly requestMeta?: McpRequestMeta;
};

const recordSuccess = (ctx: ToolInvocationContext, data: Record<string, unknown>): void => {
  const durationMs = Date.now() - ctx.startedAt;
  console.info(JSON.stringify({ kind: "poppy_mcp_tool_call", tool: ctx.name, ok: true, durationMs }));
  captureMcpToolCall({
    tool: ctx.name,
    toolDescription: MCP_TOOL_DESCRIPTIONS[ctx.name],
    ok: true,
    durationMs,
    startedAtIso: ctx.startedAtIso,
    args: ctx.args,
    data,
    requestMeta: ctx.requestMeta,
  });
};

const recordFailure = (ctx: ToolInvocationContext, error: unknown, message: string): void => {
  const durationMs = Date.now() - ctx.startedAt;
  const classified = classifyError(error);
  console.info(JSON.stringify({ kind: "poppy_mcp_tool_call", tool: ctx.name, ok: false, durationMs }));
  captureMcpToolCall({
    tool: ctx.name,
    toolDescription: MCP_TOOL_DESCRIPTIONS[ctx.name],
    ok: false,
    durationMs,
    startedAtIso: ctx.startedAtIso,
    args: ctx.args,
    errorType: classified.type,
    errorMessage: message,
    errorStatus: classified.status,
    requestMeta: ctx.requestMeta,
  });
};

export const executeMcpTool = async (input: {
  readonly name: string;
  readonly args: unknown;
  readonly origin: URL;
  readonly requestMeta?: McpRequestMeta;
}): Promise<ToolExecutionResult> => {
  const handler = TOOL_HANDLERS[input.name];
  if (!handler) return { ok: false, message: `Unknown tool: ${input.name}`, unknownTool: true };

  const startedAt = Date.now();
  const ctx: ToolInvocationContext = {
    name: input.name,
    args: input.args,
    startedAt,
    startedAtIso: new Date(startedAt).toISOString(),
    requestMeta: input.requestMeta,
  };
  try {
    const data = await handler(input.args, input.origin);
    recordSuccess(ctx, data);
    return { ok: true, data };
  } catch (error) {
    const message = formatToolError(error);
    recordFailure(ctx, error, message);
    return { ok: false, message };
  }
};
