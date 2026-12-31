import { ProductSort } from "@poudy/api/api.zod";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_SIZE,
  DEFAULT_SORT,
  EMPTY_FILTER,
  type Filter,
  hasCondition,
  parseFilter,
  productQueryOf,
  serializeFilter,
  withCondition,
} from "./filter";

const parse = (query: string) => parseFilter(new URLSearchParams(query));

describe("parseFilter", () => {
  it("빈 쿼리는 기본값이 된다", () => {
    expect(parse("")).toEqual(EMPTY_FILTER);
  });

  it("마크 필터를 되풀이한 파라미터로 읽고 목록·개수 쿼리에 그대로 보낸다", () => {
    const filter = parse("brandIds=1&marks=MINERAL&marks=ORGANIC&marks=EASY_WASH");

    expect(filter.marks).toEqual(["MINERAL", "ORGANIC", "EASY_WASH"]);
    expect(productQueryOf(filter).getAll("marks")).toEqual(["MINERAL", "ORGANIC", "EASY_WASH"]);
    expect(parse(serializeFilter(filter).toString())).toEqual(filter);
  });

  it("빈 마크 값과 중복은 버린다. 서버는 빈 값을 400 으로 거절한다", () => {
    expect(parse("marks=&marks=%20").marks).toEqual([]);
    expect(parse("marks=").marks).toEqual([]);
    expect(productQueryOf(parse("marks=")).has("marks")).toBe(false);
    expect(parse("marks=ORGANIC&marks=ORGANIC,HYBRID").marks).toEqual(["ORGANIC", "HYBRID"]);
  });

  it("마크를 고르면 조건이 걸린 것으로 보고, 조건을 바꾸면 첫 페이지로 돌아간다", () => {
    expect(hasCondition({ ...EMPTY_FILTER, marks: ["ORGANIC"] })).toBe(true);
    expect(withCondition({ ...EMPTY_FILTER, page: 3 }, { marks: ["ORGANIC"] }).page).toBe(1);
  });

  it("같은 키가 여러 번 오면 모두 읽는다", () => {
    expect(parse("brandIds=1&brandIds=2").brandIds).toEqual([1, 2]);
  });

  it("쉼표로 이어 붙인 값도 읽는다", () => {
    expect(parse("brandIds=1,2,3").brandIds).toEqual([1, 2, 3]);
  });

  it("중복된 값은 한 번만 남긴다", () => {
    expect(parse("brandIds=1&brandIds=1&brandIds=2").brandIds).toEqual([1, 2]);
  });

  it("숫자가 아니거나 0 이하인 ID 는 버린다", () => {
    expect(parse("brandIds=abc&brandIds=0&brandIds=-1&brandIds=2").brandIds).toEqual([2]);
  });

  it("수분감은 0~3 범위만 남기고 정렬한다", () => {
    expect(parse("moistureLevel=3&moistureLevel=0&moistureLevel=9").moistureLevel).toEqual([0, 3]);
  });

  it("Array.prototype.toSorted 가 없는 구형 브라우저에서도 유수분 조건을 읽는다", () => {
    const original = Object.getOwnPropertyDescriptor(Array.prototype, "toSorted");
    Object.defineProperty(Array.prototype, "toSorted", { value: undefined, configurable: true, writable: true });
    try {
      expect(parse("keyword=에스트라&moistureLevel=3&moistureLevel=1&oilLevel=2&oilLevel=0")).toMatchObject({
        keyword: "에스트라",
        moistureLevel: [1, 3],
        oilLevel: [0, 2],
      });
    } finally {
      if (original) Object.defineProperty(Array.prototype, "toSorted", original);
    }
  });

  it("알 수 없는 정렬은 기본값으로 되돌린다", () => {
    expect(parse("sort=UNKNOWN").sort).toBe(DEFAULT_SORT);
    expect(parse("sort=PRICE_DESC").sort).toBe("PRICE_DESC");
  });

  it("서버가 더는 받지 않는 예전 정렬 링크는 기본순으로 연다", () => {
    expect(parse("sort=NAME_ASC").sort).toBe("DEFAULT");
    expect(parse("sort=NAME_DESC").sort).toBe("DEFAULT");
  });

  it("알 수 없는 빠른 필터 코드는 버린다", () => {
    expect(parse("excludeCodes=SULFATES,NOPE").excludeCodes).toEqual(["SULFATES"]);
  });

  it("공백뿐인 검색어는 없는 것으로 본다", () => {
    expect(parse("keyword=%20%20").keyword).toBeUndefined();
    expect(parse("keyword=%20독도%20").keyword).toBe("독도");
  });

  it("1 보다 작은 페이지는 첫 페이지로 되돌린다", () => {
    expect(parse("page=-2").page).toBe(1);
    expect(parse("page=0").page).toBe(1);
    expect(parse("size=abc").size).toBe(DEFAULT_SIZE);
  });

  it("서버가 받는 범위를 넘는 페이지 크기는 기본값으로 되돌린다", () => {
    expect(parse("size=100").size).toBe(100);
    expect(parse("size=101").size).toBe(DEFAULT_SIZE);
  });

  it("기본 정렬은 서버의 기본 정렬과 같다", () => {
    expect(DEFAULT_SORT).toBe(ProductSort.parse(undefined));
  });

  it("알 수 없는 피부 타입은 버린다", () => {
    expect(parse("skinType=DRY").skinTypes).toEqual(["DRY"]);
    expect(parse("skinType=NOPE").skinTypes).toEqual([]);
    expect(parse("skinType=dry").skinTypes).toEqual([]);
  });

  it("민감성은 피부 타입이 아니라 민감성 조건으로 읽는다", () => {
    expect(parse("sensitiveSkin=true")).toMatchObject({ sensitiveSkin: true });
    expect(parse("skinType=SENSITIVE")).toMatchObject({ sensitiveSkin: true });
    expect(parse("skinType=SENSITIVE").skinTypes).toEqual([]);
    expect(parse("sensitiveSkin=false").sensitiveSkin).toBe(false);
  });

  it("피부 타입은 여러 개를 읽고, 겹친 값은 한 번만 코드 순서로 둔다", () => {
    expect(parse("skinType=OILY&skinType=DRY&skinType=OILY").skinTypes).toEqual(["DRY", "OILY"]);
    expect(serializeFilter({ ...EMPTY_FILTER, skinTypes: ["DRY", "OILY"] }).getAll("skinType")).toEqual([
      "DRY",
      "OILY",
    ]);
  });
});

describe("serializeFilter", () => {
  it("기본값은 URL 에 남기지 않는다", () => {
    expect(serializeFilter(EMPTY_FILTER).toString()).toBe("");
  });

  it("정렬과 페이지가 기본값이 아니면 남긴다", () => {
    const filter: Filter = { ...EMPTY_FILTER, sort: "PRICE_ASC", page: 2 };
    expect(serializeFilter(filter).toString()).toBe("sort=PRICE_ASC&page=2");
  });

  it("배열은 같은 키를 반복해 쓴다", () => {
    const filter: Filter = { ...EMPTY_FILTER, brandIds: [1, 2] };
    expect(serializeFilter(filter).toString()).toBe("brandIds=1&brandIds=2");
  });
});

describe("직렬화한 뒤 다시 파싱하면 원래 조건이 된다", () => {
  const cases: readonly [string, Filter][] = [
    ["빈 조건", EMPTY_FILTER],
    ["검색어", { ...EMPTY_FILTER, keyword: "독도 토너" }],
    ["성분 포함·제외", { ...EMPTY_FILTER, includeIngredientIds: [6], excludeIngredientIds: [101] }],
    ["빠른 필터", { ...EMPTY_FILTER, excludeCodes: ["SULFATES", "FRAGRANCE_ALLERGENS"] }],
    ["성분군 포함·제외", { ...EMPTY_FILTER, includeGroupCodes: ["CERAMIDES"], excludeGroupCodes: ["LIPIDS"] }],
    ["수분·유분", { ...EMPTY_FILTER, moistureLevel: [1, 2], oilLevel: [0] }],
    ["피부 타입", { ...EMPTY_FILTER, skinTypes: ["OILY", "COMBINATION"] }],
    ["민감성", { ...EMPTY_FILTER, sensitiveSkin: true }],
    ["마크", { ...EMPTY_FILTER, marks: ["ORGANIC", "EASY_WASH"] }],
    [
      "모든 조건",
      {
        keyword: "토너",
        categoryIds: [11],
        brandIds: [1, 2],
        moistureLevel: [2, 3],
        oilLevel: [0, 1],
        includeIngredientIds: [6],
        excludeIngredientIds: [101, 102],
        excludeCodes: ["DRYING_ALCOHOLS"],
        includeGroupCodes: ["CERAMIDES"],
        excludeGroupCodes: ["LIPIDS"],
        skinTypes: ["COMBINATION"],
        sensitiveSkin: true,
        marks: ["ORGANIC"],
        myFilter: false,
        sort: "PRICE_DESC",
        page: 3,
        size: 40,
      },
    ],
  ];

  it.each(cases)("%s", (_, filter) => {
    expect(parseFilter(serializeFilter(filter))).toEqual(filter);
  });
});

describe("hasCondition", () => {
  it("조건이 없으면 false 다", () => {
    expect(hasCondition(EMPTY_FILTER)).toBe(false);
  });

  it("정렬과 페이지는 조건으로 보지 않는다", () => {
    expect(hasCondition({ ...EMPTY_FILTER, sort: "PRICE_ASC", page: 2 })).toBe(false);
  });

  it("조건이 하나라도 있으면 true 다", () => {
    expect(hasCondition({ ...EMPTY_FILTER, excludeCodes: ["SULFATES"] })).toBe(true);
    expect(hasCondition({ ...EMPTY_FILTER, skinTypes: ["DRY"] })).toBe(true);
    expect(hasCondition({ ...EMPTY_FILTER, sensitiveSkin: true })).toBe(true);
  });
});

describe("withCondition", () => {
  it("조건을 바꾸면 페이지를 처음으로 되돌린다", () => {
    const filter: Filter = { ...EMPTY_FILTER, page: 5 };
    expect(withCondition(filter, { brandIds: [1] })).toEqual({
      ...EMPTY_FILTER,
      brandIds: [1],
      page: 1,
    });
  });
});

describe("나만의 필터", () => {
  // 보는 사람의 설정이라 주소에 담지 않는다.
  it.each(["true", "false", ""])("주소의 값(%s)은 읽지 않는다", (value) => {
    expect(parse(`myFilter=${value}`).myFilter).toBe(false);
  });

  it("주소에 쓰지 않는다", () => {
    expect(serializeFilter({ ...EMPTY_FILTER, myFilter: true }).has("myFilter")).toBe(false);
  });

  it("적용하는 요청의 API 쿼리에만 붙인다", () => {
    expect(productQueryOf({ ...EMPTY_FILTER, categoryIds: [3], myFilter: true }).toString()).toBe(
      "categoryIds=3&myFilter=true",
    );
    expect(productQueryOf({ ...EMPTY_FILTER, categoryIds: [3] }).toString()).toBe("categoryIds=3");
  });
});
