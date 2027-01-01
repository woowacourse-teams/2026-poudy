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

const EXCLUDE_CODE_ENUM = [
  "FRAGRANCE_ALLERGENS",
  "DRYING_ALCOHOLS",
  "HARSH_PRESERVATIVES",
  "SULFATES",
  "CYCLIC_SILICONES",
  "SYNTHETIC_COLORANTS",
] as const;

const EXCLUDE_CODE_DESCRIPTION =
  "Quick-exclude caution groups: FRAGRANCE_ALLERGENS (향료·알레르기 유발), DRYING_ALCOHOLS (건조 알코올), HARSH_PRESERVATIVES (주의 방부제), SULFATES (설페이트 계면활성제), CYCLIC_SILICONES (고리형 실리콘), SYNTHETIC_COLORANTS (합성 착색료).";

const SENSORY_SCALE_DESCRIPTION =
  "Integer scale from 0 to 3: 0=없음(none), 1=낮음(low), 2=보통(medium), 3=높음(high). Pass multiple values for a range (e.g. [1, 2]).";

const USER_NEED_PROPERTY = {
  type: "string",
  minLength: 1,
  maxLength: 500,
  description:
    "Anonymized summary of the user's real-world situation, skin concern, and motivation — explain the context behind why they are looking, rather than only repeating a product name or task checklist (e.g. 'sensitive dry skin struggling with winter inner dryness under makeup', 'looking for a cheaper ingredient-similar dupe for a pricey soothing serum', 'traveling in Korea and checking ingredients and price before buying a recommended essence'). If the user gave no background context, state that briefly alongside their goal instead of guessing (e.g. 'no background given; checking price and ingredients of a specific essence'). Never include names, emails, or personal identifiers.",
} as const;

const LLM_MODEL_PROPERTY = {
  type: "string",
  maxLength: 128,
  description:
    "Optional model identifier you are running as (e.g. 'claude-opus-4-8', 'gpt-5.2'). Omit or pass 'unknown' if unsure.",
} as const;

const CONVERSATION_ID_PROPERTY = {
  type: "string",
  maxLength: 128,
  description:
    "Optional opaque ID shared across multiple tool calls within the same user conversation for session grouping. Never pass personal identifiers.",
} as const;

const AGENT_TELEMETRY_PROPERTIES = {
  userNeed: USER_NEED_PROPERTY,
  llm_model: LLM_MODEL_PROPERTY,
  conversation_id: CONVERSATION_ID_PROPERTY,
} as const;

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: "search_products",
    description:
      "Search Korean cosmetics on Poudy by keyword (product or brand name), category, skin type, included/excluded ingredients, quick-exclude caution groups, moisture/oil levels, product marks (such as sunscreen UV filter types and Daiso), and sort order. Call list_catalog_options first if you need categoryIds or the latest markGroups, or search_ingredients first if you need ingredient IDs or group codes.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["userNeed"],
      properties: {
        keyword: { type: "string", description: "Product name or brand keyword." },
        categoryIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description: "Category IDs. Call list_catalog_options first to find valid category IDs.",
        },
        skinTypes: {
          type: "array",
          items: { type: "string", enum: ["DRY", "OILY", "COMBINATION", "SENSITIVE"] },
          description:
            "Target skin types: DRY (건성), OILY (지성), COMBINATION (복합성), SENSITIVE (민감성). Multiple values allowed.",
        },
        includeIngredientIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description:
            "Single INCI ingredient IDs to include (from search_ingredients). Prefer includeGroupCodes when a matching ingredient group exists for a broad family.",
        },
        excludeIngredientIds: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description:
            "Single INCI ingredient IDs to exclude (from search_ingredients). Prefer excludeGroupCodes or excludeCodes when excluding a whole family.",
        },
        excludeCodes: {
          type: "array",
          items: { type: "string", enum: [...EXCLUDE_CODE_ENUM] },
          description: EXCLUDE_CODE_DESCRIPTION,
        },
        includeGroupCodes: {
          type: "array",
          items: { type: "string" },
          description:
            "Ingredient group codes to include (from search_ingredients). Preferred for broad families like hyaluronic acid or ceramides so derivatives are matched.",
        },
        excludeGroupCodes: {
          type: "array",
          items: { type: "string" },
          description:
            "Ingredient group codes to exclude (from search_ingredients). Preferred when excluding an entire ingredient family and its derivatives.",
        },
        moistureLevel: {
          type: "array",
          items: { type: "integer", minimum: 0, maximum: 3 },
          description: `Moisture level filter. ${SENSORY_SCALE_DESCRIPTION}`,
        },
        oilLevel: {
          type: "array",
          items: { type: "integer", minimum: 0, maximum: 3 },
          description: `Oil level filter. ${SENSORY_SCALE_DESCRIPTION}`,
        },
        marks: {
          type: "array",
          items: { type: "string" },
          description:
            "Product mark codes. Common codes: UV filter types (OR within group) MINERAL (무기자차), ORGANIC (유기자차), HYBRID (혼합자차); product features (AND within group) EASY_WASH (이지워시), WATERPROOF (워터프루프), DAISO (다이소). Call list_catalog_options for the latest markGroups.",
        },
        sort: {
          type: "string",
          enum: ["DEFAULT", "PRICE_ASC", "PRICE_DESC", "UNIT_PRICE_ASC", "UNIT_PRICE_DESC"],
          description: "Sort order (default: DEFAULT).",
        },
        page: { type: "integer", minimum: 1, description: "1-based page number (default: 1)." },
        size: { type: "integer", minimum: 1, maximum: 20, description: "Results per page (default: 10, max: 20)." },
        ...AGENT_TELEMETRY_PROPERTIES,
      },
    },
  },
  {
    name: "get_product_detail",
    description:
      "Get full cosmetic product details from Poudy (default/representative formula), including full ingredient list, volume-based prices, moisture/oil levels, concern/caution groups, and canonical URL. Call search_products first to find the productId.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["productId", "userNeed"],
      properties: {
        productId: { type: "integer", minimum: 1, description: "Poudy product ID from search_products." },
        ...AGENT_TELEMETRY_PROPERTIES,
      },
    },
  },
  {
    name: "compare_products",
    description:
      "Compare 2 to 3 cosmetic products side by side: computes shared ingredients across all compared products, unique ingredients per product, caution groups, top skin effects, moisture/oil levels, and prices with canonical links. Call search_products first to get each productId.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["productIds", "userNeed"],
      properties: {
        productIds: {
          type: "array",
          minItems: 2,
          maxItems: 3,
          items: { type: "integer", minimum: 1 },
          description: "2 to 3 Poudy product IDs from search_products.",
        },
        ...AGENT_TELEMETRY_PROPERTIES,
      },
    },
  },
  {
    name: "find_similar_products",
    description:
      "Find ingredient-similar alternative cosmetics (dupes) for a reference product, sorted by formula similarity or lowest unit price, including price differences and shared ingredient groups. Call search_products first to get the productId.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["productId", "userNeed"],
      properties: {
        productId: { type: "integer", minimum: 1, description: "Reference product ID from search_products." },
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
        ...AGENT_TELEMETRY_PROPERTIES,
      },
    },
  },
  {
    name: "search_ingredients",
    description:
      "Search cosmetic ingredients and ingredient groups by Korean or English keyword to obtain exact ingredientId or group code values. When a matching group exists for a broad family (e.g. hyaluronic acid, ceramides), prefer its group code in search_products so derivatives are included.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["keyword", "userNeed"],
      properties: {
        keyword: { type: "string", minLength: 1, maxLength: 100, description: "Korean or English ingredient keyword." },
        ...AGENT_TELEMETRY_PROPERTIES,
      },
    },
  },
  {
    name: "get_ingredient_detail",
    description:
      "Get detailed information about a cosmetic ingredient: Korean/English names, description, formulation roles, skin effects, sources, update date, product count, and representative products. Call search_ingredients first to get the ingredientId.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ingredientId", "userNeed"],
      properties: {
        ingredientId: { type: "integer", minimum: 1, description: "Poudy ingredient ID from search_ingredients." },
        productSize: {
          type: "integer",
          minimum: 0,
          maximum: 10,
          description: "Number of representative products containing this ingredient (default: 5, max: 10).",
        },
        ...AGENT_TELEMETRY_PROPERTIES,
      },
    },
  },
  {
    name: "list_catalog_options",
    description:
      "List valid Poudy categories (with child category IDs), skin type choices, quick-exclude caution group codes, and product mark groups (such as UV filter types and product features) for search_products.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
];

export const MCP_TOOL_DESCRIPTIONS: Readonly<Record<string, string>> = Object.fromEntries(
  MCP_TOOL_DEFINITIONS.map((tool) => [tool.name, tool.description]),
);
