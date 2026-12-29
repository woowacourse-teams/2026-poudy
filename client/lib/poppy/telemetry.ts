import { after } from "next/server";

const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
const CAPTURE_TIMEOUT_MS = 2_000;
const ANALYTICS_SCHEMA_VERSION = 4;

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

export const capturePoppyEvent = (event: string, properties: Readonly<Record<string, unknown>>): void => {
  const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  const environment = process.env.NEXT_PUBLIC_ENVIRONMENT ?? "development";
  if (!apiKey || environment === "development") return;

  const payload = {
    api_key: apiKey,
    event,
    distinct_id: "poppy-agent",
    properties: {
      ...properties,
      $process_person_profile: false,
      analytics_schema_version: ANALYTICS_SCHEMA_VERSION,
      environment,
    },
  };

  scheduleTask(() => postCapture(captureEndpointOf(), payload));
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const numberIdsFrom = (value: unknown): number[] | undefined => {
  if (typeof value === "number" && Number.isInteger(value)) return [value];
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((item): item is number => typeof item === "number" && Number.isInteger(item));
  return ids.length > 0 ? ids : undefined;
};

const comparedProductIdsOf = (products: unknown): number[] | undefined => {
  if (!Array.isArray(products)) return undefined;
  const ids = products
    .map((entry) => asRecord(entry).productId)
    .filter((id): id is number => typeof id === "number" && Number.isInteger(id));
  return ids.length > 0 ? ids : undefined;
};

const resultCountOf = (data?: Record<string, unknown>): number | undefined => {
  if (!data) return undefined;
  if (Array.isArray(data.items)) return data.items.length;
  if (Array.isArray(data.products)) return data.products.length;
  if (Array.isArray(data.ingredients)) return data.ingredients.length;
  return undefined;
};

export const extractMcpTelemetryProperties = (
  args: unknown,
  data?: Record<string, unknown>,
): Record<string, unknown> => {
  const record = asRecord(args);
  const productIds = numberIdsFrom(record.productId) ?? comparedProductIdsOf(record.products);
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
    ...(typeof record.sort === "string" ? { sort: record.sort } : {}),
    ...(resultCount !== undefined ? { result_count: resultCount } : {}),
  };
};
