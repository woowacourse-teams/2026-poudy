import type {
  BrandOverviewResponse,
  CategoryListResponse,
  IngredientDetailResponse,
  IngredientGroupListResponse,
  IngredientListResponse,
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

const urlOf = (origin: URL, path: string): string => new URL(path, origin).toString();

const productLinkOf = (detail: ProductDetailResponse, origin: URL, requestedPartId?: number): string => {
  const defaultPartId = detail.productParts[0]?.id;
  const linkPartId = requestedPartId && requestedPartId !== defaultPartId ? requestedPartId : undefined;
  return urlOf(origin, partHref(detail.id, linkPartId));
};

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
    oilLevel: item.oilLevel,
    sensitiveSkin: item.sensitiveSkin,
    marks: item.marks.map((mark) => mark.name),
    url: urlOf(origin, `/products/${item.id}`),
  })),
  note: DATA_DISCLAIMER,
});

const formatSelectedPart = (selected: NonNullable<ProductDetailResponse["selectedPart"]>, origin: URL) => ({
  id: selected.id,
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

export const formatProductDetail = (detail: ProductDetailResponse, origin: URL, requestedPartId?: number) => ({
  id: detail.id,
  name: detail.name,
  brand: detail.brand.name,
  url: productLinkOf(detail, origin, requestedPartId),
  categories: detail.categories.map((cat) => (cat.child ? `${cat.name} > ${cat.child.name}` : cat.name)),
  marks: detail.marks.map((mark) => mark.name),
  variants: detail.variants.map((v) => ({
    price: v.price,
    volume: `${v.volumeValue}${v.volumeUnit}`,
    status: v.status,
  })),
  moistureLevel: detail.moistureLevel,
  oilLevel: detail.oilLevel,
  sensitiveSkin: detail.sensitiveSkin,
  productParts: detail.productParts.map((part) => ({
    id: part.id,
    name: part.name,
    cautionCount: part.cautionCount,
  })),
  selectedPart: detail.selectedPart ? formatSelectedPart(detail.selectedPart, origin) : null,
  updatedAt: detail.updatedAt,
  note: DATA_DISCLAIMER,
});

type ComparedEntry = {
  readonly detail: ProductDetailResponse;
  readonly comparison?: ProductComparisonItemResponse;
  readonly requestedPartId?: number;
};

type IngredientRef = { readonly id: number; readonly koreanName: string };

const ingredientSetOf = (detail: ProductDetailResponse): Map<number, IngredientRef> =>
  new Map((detail.selectedPart?.ingredients ?? []).map((ing) => [ing.id, { id: ing.id, koreanName: ing.koreanName }]));

const computeSharedIngredients = (maps: readonly Map<number, IngredientRef>[]): IngredientRef[] => {
  const [first, ...rest] = maps;
  if (!first) return [];
  return [...first.values()].filter((ing) => rest.every((other) => other.has(ing.id)));
};

const cautionGroupsOf = (comparison?: ProductComparisonItemResponse) =>
  comparison?.selectedPart?.cautionGroups
    .filter((g) => g.contains)
    .map((g) => ({ code: g.code, name: g.name, ingredients: g.ingredients.map((i) => i.koreanName) })) ?? [];

const formatComparedProduct = (entry: ComparedEntry, otherSets: readonly Map<number, IngredientRef>[], origin: URL) => {
  const { detail, comparison, requestedPartId } = entry;
  const ownIngredients = detail.selectedPart?.ingredients ?? [];
  const uniqueIngredients = ownIngredients
    .filter((ing) => otherSets.every((other) => !other.has(ing.id)))
    .map((ing) => ({ id: ing.id, koreanName: ing.koreanName }));

  return {
    id: detail.id,
    name: detail.name,
    brand: detail.brand.name,
    partName: detail.selectedPart?.name ?? null,
    url: productLinkOf(detail, origin, requestedPartId),
    variants: detail.variants.map((v) => ({ price: v.price, volume: `${v.volumeValue}${v.volumeUnit}` })),
    moistureLevel: comparison?.selectedPart?.moistureLevel ?? detail.moistureLevel,
    oilLevel: comparison?.selectedPart?.oilLevel ?? detail.oilLevel,
    sensitiveSkin: detail.sensitiveSkin,
    topSkinEffects: comparison?.selectedPart?.skinEffects.map((e) => e.name) ?? [],
    cautionGroups: cautionGroupsOf(comparison),
    totalIngredientCount: ownIngredients.length,
    uniqueIngredientCount: uniqueIngredients.length,
    uniqueIngredients,
  };
};

export const formatProductComparison = (entries: readonly ComparedEntry[], origin: URL) => {
  const ingredientMaps = entries.map((entry) => ingredientSetOf(entry.detail));
  const sharedIngredients = computeSharedIngredients(ingredientMaps);
  const selections = entries.map((e) => {
    const defaultPartId = e.detail.productParts[0]?.id;
    const partId = e.requestedPartId && e.requestedPartId !== defaultPartId ? e.requestedPartId : undefined;
    return { productId: e.detail.id, ...(partId ? { partId } : {}) };
  });

  return {
    compareUrl: urlOf(origin, comparisonHref(selections)),
    sharedIngredientCount: sharedIngredients.length,
    sharedIngredients,
    products: entries.map((entry, idx) =>
      formatComparedProduct(
        entry,
        ingredientMaps.filter((_, otherIdx) => otherIdx !== idx),
        origin,
      ),
    ),
    note: DATA_DISCLAIMER,
  };
};

export const formatSimilarProducts = (productId: number, response: ProductSimilarityWithGroups, origin: URL) => ({
  referenceProductId: productId,
  referencePartId: response.partId,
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
    oilLevel: item.oilLevel,
    sharedIngredientGroups: (item.sharedIngredientGroups ?? []).map((g) => g.name),
    containsExcludedIngredient: item.containsExcludedIngredient,
    url: urlOf(origin, partHref(item.id, item.defaultPart === false ? item.partId : undefined)),
  })),
  note: DATA_DISCLAIMER,
});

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
    ingredientIds: group.ingredientIds,
    url: urlOf(origin, `/ingredient-groups/${encodeURIComponent(group.code)}`),
  })),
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

const formatBrands = (brands: BrandOverviewResponse, origin: URL) =>
  brands.items.map((brand) => ({
    id: brand.id,
    name: brand.name,
    englishName: brand.englishName,
    productCount: brand.productCount,
    url: urlOf(origin, `/brands/${brand.id}`),
  }));

export const formatCatalogOptions = (
  options: {
    readonly categories: CategoryListResponse;
    readonly skinOptions: SkinOptionsResponse;
    readonly excludeCodes: IngredientGroupListResponse;
    readonly brands?: BrandOverviewResponse;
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
  ...(options.brands ? { brands: formatBrands(options.brands, origin) } : {}),
});
