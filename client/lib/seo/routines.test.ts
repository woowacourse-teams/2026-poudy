import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { metadata as addMetadata } from "@/app/routines/[routineId]/add/page";
import Page, { metadata as detailMetadata } from "@/app/routines/[routineId]/page";
import { metadata as myMetadata } from "@/app/routines/my/page";

const props = (routineId: string): PageProps<"/routines/[routineId]"> => ({
  params: Promise.resolve({ routineId }),
  searchParams: Promise.resolve({}),
});

describe("루틴 색인", () => {
  it("루틴 상세·제품 추가·내 루틴은 색인하지 않고 공유 카드도 만들지 않는다", () => {
    [detailMetadata, addMetadata, myMetadata].forEach((metadata) => {
      expect(metadata).toMatchObject({ robots: { index: false }, openGraph: null, twitter: null });
    });
  });

  it("루틴 상세는 숫자 ID만 화면에 넘긴다", async () => {
    expect((await Page(props("7"))).props).toEqual({ routineId: 7 });
  });

  it.each(["0", "-1", "abc", "9007199254740993"])("%s 는 없는 루틴으로 본다", async (routineId) => {
    await expect(Page(props(routineId))).rejects.toThrow("NOT_FOUND");
  });
});
