/**
 * 구성품을 고른 제품 상세 주소. 기본(첫 번째) 구성품이면 쿼리 없는 정규 주소를 쓰고,
 * 2번째 이상 구성품을 특정할 때만 `partId`를 붙인다.
 */
export const partHref = (productId: number, partId: number, defaultPart = false): string => {
  if (defaultPart) return `/products/${productId}`;
  const query = new URLSearchParams([["partId", String(partId)]]);
  return `/products/${productId}?${query}`;
};

/** 구성품의 순서 표기. 탭과 칩이 이름 앞에 두 자리로 붙인다(01, 02 …). 응답에 따로 이름 붙은 순서가 없어 차례로 센다. */
export const partOrder = (index: number): string => String(index + 1).padStart(2, "0");
