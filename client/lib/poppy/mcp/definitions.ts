type JsonSchema = {
  readonly type: string;
  readonly description?: string;
  readonly properties?: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
};

export type McpToolDefinition = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly annotations: {
    readonly readOnlyHint: true;
    readonly destructiveHint: false;
    readonly idempotentHint: true;
    readonly openWorldHint: false;
  };
};

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: "search_products",
    description:
      "Search Korean cosmetics on Poudy by keyword, category, brand, skin type, included/excluded ingredients, caution exclusion codes, moisture/oil levels, and sort order. Returns product IDs, prices, sensory levels, and canonical Poudy URLs.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        keyword: { type: "string", description: "Product name or brand keyword." },
        categoryIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description: "Category IDs from list_catalog_options.",
        },
        brandIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description: "Brand IDs from list_catalog_options.",
        },
        skinTypes: {
          type: "array",
          items: { type: "string", enum: ["DRY", "OILY", "COMBINATION"] },
          description: "Target skin types.",
        },
        sensitiveSkin: { type: "boolean", description: "Filter for sensitive-skin-suitable products." },
        includeIngredientIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description: "Ingredient IDs to include.",
        },
        excludeIngredientIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description: "Ingredient IDs to exclude.",
        },
        excludeCodes: {
          type: "array",
          items: { type: "string" },
          description: "Quick-exclude caution group codes from list_catalog_options.",
        },
        includeGroupCodes: {
          type: "array",
          items: { type: "string" },
          description: "Ingredient group codes to include.",
        },
        excludeGroupCodes: {
          type: "array",
          items: { type: "string" },
          description: "Ingredient group codes to exclude.",
        },
        moistureLevel: {
          type: "array",
          items: { type: "integer", minimum: 0, maximum: 3 },
          description: "Moisture levels (0-3).",
        },
        oilLevel: {
          type: "array",
          items: { type: "integer", minimum: 0, maximum: 3 },
          description: "Oil levels (0-3).",
        },
        sort: {
          type: "string",
          enum: ["DEFAULT", "PRICE_ASC", "PRICE_DESC", "UNIT_PRICE_ASC", "UNIT_PRICE_DESC"],
          description: "Sort order (default: DEFAULT).",
        },
        page: { type: "integer", minimum: 1, description: "1-based page number (default: 1)." },
        size: { type: "integer", minimum: 1, maximum: 20, description: "Results per page (default: 10, max: 20)." },
      },
    },
  },
  {
    name: "get_product_detail",
    description:
      "Get full cosmetic product details from Poudy, including full ingredient list, multi-part components (such as 1제/2제), volume-based prices, moisture/oil levels, concern/caution groups, YouTube mentions, and canonical URL.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["productId"],
      properties: {
        productId: { type: "integer", minimum: 1, description: "Poudy product ID." },
        partId: { type: "integer", minimum: 1, description: "Optional component part ID for multi-part products." },
      },
    },
  },
  {
    name: "compare_products",
    description:
      "Compare 2 to 3 cosmetic products side by side: computes shared ingredients across all compared products, unique ingredients per product, caution groups, top skin effects, moisture/oil levels, and prices with canonical links.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["products"],
      properties: {
        products: {
          type: "array",
          minItems: 2,
          maxItems: 3,
          description: "2 to 3 product selections to compare.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["productId"],
            properties: {
              productId: { type: "integer", minimum: 1 },
              partId: { type: "integer", minimum: 1 },
            },
          },
        },
      },
    },
  },
  {
    name: "find_similar_products",
    description:
      "Find ingredient-similar alternative cosmetics (dupes) for a reference product, sorted by formula similarity or lowest unit price, including price differences and shared ingredient groups.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["productId"],
      properties: {
        productId: { type: "integer", minimum: 1, description: "Reference product ID." },
        partId: { type: "integer", minimum: 1, description: "Optional part ID for multi-part products." },
        size: {
          type: "integer",
          minimum: 1,
          maximum: 10,
          description: "Number of similar products to return (default: 5, max: 10).",
        },
        sort: {
          type: "string",
          enum: ["SIMILARITY", "UNIT_PRICE_ASC"],
          description: "Sort by ingredient similarity (SIMILARITY) or best unit price (UNIT_PRICE_ASC).",
        },
      },
    },
  },
  {
    name: "search_ingredients",
    description:
      "Search cosmetic ingredients and ingredient groups by Korean or English keyword to obtain ingredientId or group code values for filtering or detailed lookup.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["keyword"],
      properties: {
        keyword: { type: "string", minLength: 1, maxLength: 100, description: "Korean or English ingredient keyword." },
      },
    },
  },
  {
    name: "get_ingredient_detail",
    description:
      "Get detailed information about a cosmetic ingredient: Korean/English names, description, formulation roles, skin effects, sources, update date, product count, and representative products.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ingredientId"],
      properties: {
        ingredientId: { type: "integer", minimum: 1, description: "Poudy ingredient ID." },
        productSize: {
          type: "integer",
          minimum: 0,
          maximum: 10,
          description: "Number of representative products containing this ingredient (default: 5, max: 10).",
        },
      },
    },
  },
  {
    name: "list_catalog_options",
    description:
      "List valid Poudy filter options: categories (with child IDs), skin type choices, quick-exclude caution group codes, and optionally brands.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        includeBrands: {
          type: "boolean",
          description: "Include brand IDs and names (default: false to keep context compact).",
        },
      },
    },
  },
];
