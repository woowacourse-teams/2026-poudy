import type {
  CategoryListResponse,
  IngredientDetailResponse,
  IngredientGroupListResponse,
  IngredientListResponse,
  MarkGroupOptionResponse,
  ProductComparisonItemResponse,
  ProductDetailResponse,
  ProductPageResponse,
  SkinOptionsResponse,
} from "@poudy/api/api.zod";

import type { ProductSimilarityWithGroups } from "@/lib/api/shared-ingredient-groups";
import { comparisonHref } from "@/lib/domain/product-comparison";
import { partHref } from "@/lib/domain/product-parts";

const DATA_DISCLAIMER =
  "전성분과 가격은 파우디 등록 정보 기준이며 제품 리뉴얼이나 판매처에 따라 다를 수 있습니다. 성분 정보는 일반 참고용입니다.";

const SENSORY_LABELS: Readonly<Record<string, string>> = {
  "0": "없음",
  "1": "낮음",
  "2": "보통",
  "3": "높음",
};

const sensoryLabelOf = (level: number | null): string | null =>
  level === null ? null : (SENSORY_LABELS[String(level)] ?? String(level));

const urlOf = (origin: URL, path: string): string => new URL(path, origin).toString();

const ZERO_RESULTS_HINT =
  "No matching products found. Try relaxing skinTypes, marks, or excludeCodes, widening moistureLevel/oilLevel, or calling search_ingredients to filter by an ingredient group (includeGroupCodes) instead of a single ingredient ID.";

export const formatSearchProducts = (page: ProductPageResponse, origin: URL) => ({
  totalCount: page.pagination.totalElements,
  page: page.pagination.page,
  totalPages: page.pagination.totalPages,
  hasNext: page.pagination.hasNext,
  items: page.items.map((item) => ({
    id: item.id,
    name: item.name,
    brand: item.brand.name,
    price: item.price,
    volume: item.volumeValue !== null && item.volumeUnit ? `${item.volumeValue}${item.volumeUnit}` : null,
    moistureLevel: item.moistureLevel,
    moistureLabel: sensoryLabelOf(item.moistureLevel),
    oilLevel: item.oilLevel,
    oilLabel: sensoryLabelOf(item.oilLevel),
    sensitiveSkin: item.sensitiveSkin,
    marks: item.marks.map((mark) => mark.name),
    url: urlOf(origin, `/products/${item.id}`),
  })),
  ...(page.items.length === 0 ? { hint: ZERO_RESULTS_HINT } : {}),
  note: DATA_DISCLAIMER,
});

const formatSelectedPart = (selected: NonNullable<ProductDetailResponse["selectedPart"]>, origin: URL) => ({
  name: selected.name,
  ingredientCount: selected.ingredients.length,
  ingredients: selected.ingredients.map((ing) => ({
    id: ing.id,
    koreanName: ing.koreanName,
    englishName: ing.englishName,
    url: urlOf(origin, `/ingredients/${ing.id}`),
  })),
  excludeGroups: selected.excludeGroups.filter((g) => g.contains).map((g) => ({ code: g.code, name: g.name })),
  concernGroups: selected.concernGroups.map((g) => ({ code: g.code, name: g.name })),
});

export const formatProductDetail = (detail: ProductDetailResponse, origin: URL) => ({
  id: detail.id,
  name: detail.name,
  brand: detail.brand.name,
  url: urlOf(origin, `/products/${detail.id}`),
  categories: detail.categories.map((cat) => (cat.child ? `${cat.name} > ${cat.child.name}` : cat.name)),
  marks: detail.marks.map((mark) => mark.name),
  variants: detail.variants.map((v) => ({
    price: v.price,
    volume: `${v.volumeValue}${v.volumeUnit}`,
    status: v.status,
  })),
  moistureLevel: detail.moistureLevel,
  moistureLabel: sensoryLabelOf(detail.moistureLevel),
  oilLevel: detail.oilLevel,
  oilLabel: sensoryLabelOf(detail.oilLevel),
  sensitiveSkin: detail.sensitiveSkin,
  partNames: detail.productParts.map((part) => part.name).filter((name): name is string => Boolean(name)),
  selectedPart: detail.selectedPart ? formatSelectedPart(detail.selectedPart, origin) : null,
  updatedAt: detail.updatedAt,
  note: DATA_DISCLAIMER,
});

type ComparedEntry = {
  readonly detail: ProductDetailResponse;
  readonly comparison?: ProductComparisonItemResponse;
};

type IngredientRef = { readonly id: number; readonly koreanName: string };

const ingredientSetOf = (detail: ProductDetailResponse): Map<number, IngredientRef> =>
  new Map((detail.selectedPart?.ingredients ?? []).map((ing) => [ing.id, { id: ing.id, koreanName: ing.koreanName }]));

const computeSharedIngredients = (maps: readonly Map<number, IngredientRef>[]): IngredientRef[] => {
  const [first, ...rest] = maps;
  if (!first) return [];
  return [...first.values()].filter((ing) => rest.every((other) => other.has(ing.id)));
};

const COMPARISON_UNAVAILABLE_WARNING =
  "비교 요약 API 조회에 실패해 일부 제품의 cautionGroups(주의 성분)와 topSkinEffects는 null로 반환되었습니다. null은 주의 성분 없음을 뜻하지 않으며, 전성분·가격 정보는 각 제품 상세 기준입니다.";

const cautionGroupsOf = (comparison?: ProductComparisonItemResponse) => {
  const groups = comparison?.selectedPart?.cautionGroups;
  if (!groups) return null;
  return groups
    .filter((g) => g.contains)
    .map((g) => ({ code: g.code, name: g.name, ingredients: g.ingredients.map((i) => i.koreanName) }));
};

const topSkinEffectsOf = (comparison?: ProductComparisonItemResponse): string[] | null => {
  const effects = comparison?.selectedPart?.skinEffects;
  return effects ? effects.map((e) => e.name) : null;
};

const formatComparedProduct = (entry: ComparedEntry, otherSets: readonly Map<number, IngredientRef>[], origin: URL) => {
  const { detail, comparison } = entry;
  const ownIngredients = detail.selectedPart?.ingredients ?? [];
  const uniqueIngredients = ownIngredients
    .filter((ing) => otherSets.every((other) => !other.has(ing.id)))
    .map((ing) => ({ id: ing.id, koreanName: ing.koreanName }));
  const moisture = comparison?.selectedPart?.moistureLevel ?? detail.moistureLevel;
  const oil = comparison?.selectedPart?.oilLevel ?? detail.oilLevel;

  return {
    id: detail.id,
    name: detail.name,
    brand: detail.brand.name,
    url: urlOf(origin, `/products/${detail.id}`),
    marks: detail.marks.map((mark) => mark.name),
    variants: detail.variants.map((v) => ({ price: v.price, volume: `${v.volumeValue}${v.volumeUnit}` })),
    moistureLevel: moisture,
    moistureLabel: sensoryLabelOf(moisture),
    oilLevel: oil,
    oilLabel: sensoryLabelOf(oil),
    sensitiveSkin: detail.sensitiveSkin,
    topSkinEffects: topSkinEffectsOf(comparison),
    cautionGroups: cautionGroupsOf(comparison),
    totalIngredientCount: ownIngredients.length,
    uniqueIngredientCount: uniqueIngredients.length,
    uniqueIngredients,
  };
};

export const formatProductComparison = (entries: readonly ComparedEntry[], origin: URL) => {
  const ingredientMaps = entries.map((entry) => ingredientSetOf(entry.detail));
  const sharedIngredients = computeSharedIngredients(ingredientMaps);
  const selections = entries.map((e) => ({ productId: e.detail.id }));
  const products = entries.map((entry, idx) =>
    formatComparedProduct(
      entry,
      ingredientMaps.filter((_, otherIdx) => otherIdx !== idx),
      origin,
    ),
  );
  const comparisonUnavailable = products.some((p) => p.cautionGroups === null || p.topSkinEffects === null);

  return {
    compareUrl: urlOf(origin, comparisonHref(selections)),
    sharedIngredientCount: sharedIngredients.length,
    sharedIngredients,
    products,
    ...(comparisonUnavailable ? { warning: COMPARISON_UNAVAILABLE_WARNING } : {}),
    note: DATA_DISCLAIMER,
  };
};

export const formatSimilarProducts = (productId: number, response: ProductSimilarityWithGroups, origin: URL) => ({
  referenceProductId: productId,
  calculated: response.calculated,
  items: response.items.map((item) => ({
    id: item.id,
    name: item.name,
    brand: item.brand.name,
    price: item.price,
    priceDifference: item.priceDifference,
    volume: item.volumeValue !== null && item.volumeUnit ? `${item.volumeValue}${item.volumeUnit}` : null,
    unitPrice: item.unitPrice,
    unitPriceComparison: item.unitPriceComparison,
    unitPriceDifferencePercent: item.unitPriceDifferencePercent,
    moistureLevel: item.moistureLevel,
    moistureLabel: sensoryLabelOf(item.moistureLevel),
    oilLevel: item.oilLevel,
    oilLabel: sensoryLabelOf(item.oilLevel),
    sharedIngredientGroups: (item.sharedIngredientGroups ?? []).map((g) => g.name),
    containsExcludedIngredient: item.containsExcludedIngredient,
    url: urlOf(origin, partHref(item.id, item.defaultPart === false ? item.partId : undefined)),
  })),
  note: DATA_DISCLAIMER,
});

const GROUP_PRIORITY_HINT =
  "Matching ingredient group(s) found. For broad family requests (e.g. 히알루론산, 세라마이드, 시카), prefer includeGroupCodes/excludeGroupCodes in search_products so derivatives are included; use includeIngredientIds/excludeIngredientIds only for one specific INCI ingredient.";

export const formatIngredientSearch = (response: IngredientListResponse, origin: URL) => ({
  ingredients: response.items.map((item) => ({
    id: item.id,
    koreanName: item.koreanName,
    englishName: item.englishName,
    formulationRoles: item.formulationRoles,
    skinEffects: item.skinEffects,
    excludeGroups: item.excludeGroups,
    url: urlOf(origin, `/ingredients/${item.id}`),
  })),
  groups: response.groups.map((group) => ({
    code: group.code,
    name: group.name,
    ingredientCount: group.ingredientIds.length,
    ingredientIds: group.ingredientIds,
    url: urlOf(origin, `/ingredient-groups/${encodeURIComponent(group.code)}`),
  })),
  ...(response.groups.length > 0 ? { hint: GROUP_PRIORITY_HINT } : {}),
});

export const formatIngredientDetail = (detail: IngredientDetailResponse, origin: URL) => ({
  id: detail.id,
  koreanName: detail.koreanName,
  englishName: detail.englishName,
  url: urlOf(origin, `/ingredients/${detail.id}`),
  description: detail.description,
  formulationRoles: detail.formulationRoles.map((r) => r.name),
  skinEffects: detail.skinEffects.map((e) => e.name),
  groupCodes: detail.groupCodes,
  productCount: detail.productCount,
  products: detail.products.map((p) => ({
    id: p.id,
    name: p.name,
    brand: p.brand.name,
    price: p.price,
    url: urlOf(origin, `/products/${p.id}`),
  })),
  infoSources: detail.infoSources,
  effectSources: detail.effectSources,
  updatedAt: detail.updatedAt,
  note: DATA_DISCLAIMER,
});

const formatCategories = (categories: CategoryListResponse, origin: URL) =>
  categories.items.map((cat) => ({
    id: cat.id,
    name: cat.name,
    productCount: cat.productCount,
    children: cat.children.map((child) => ({
      id: child.id,
      name: child.name,
      productCount: child.productCount,
      url: urlOf(origin, `/categories/${child.id}`),
    })),
  }));

const formatMarkGroups = (markGroups: readonly MarkGroupOptionResponse[]) =>
  markGroups.map((group) => ({
    code: group.code,
    name: group.name,
    options: group.options.map((option) => ({
      code: option.code,
      name: option.name,
      productCount: option.productCount,
    })),
  }));

export const formatCatalogOptions = (
  options: {
    readonly categories: CategoryListResponse;
    readonly skinOptions: SkinOptionsResponse;
    readonly excludeCodes: IngredientGroupListResponse;
    readonly markGroups: readonly MarkGroupOptionResponse[];
  },
  origin: URL,
) => ({
  categories: formatCategories(options.categories, origin),
  skinOptions: options.skinOptions.items,
  excludeCodes: options.excludeCodes.items.map((group) => ({
    code: group.code,
    name: group.name,
    description: group.description,
  })),
  markGroups: formatMarkGroups(options.markGroups),
});
