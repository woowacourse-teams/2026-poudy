import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@poudy/design-system/toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/lib/hooks/useRoutines", async (original) => ({
  ...(await original<typeof import("@/lib/hooks/useRoutines")>()),
  useMyRoutine: () => ({ state: { status: "loading" }, retry: vi.fn(), replace: vi.fn() }),
}));

import { RoutineDetailScreen } from "./RoutineDetailScreen";

describe("루틴 초기 HTML", () => {
  it("로그인 확인 전 루틴 상세는 본문 없이 불러오는 중인 화면만 그린다", () => {
    const html = renderToStaticMarkup(<RoutineDetailScreen routineId={7} />);
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('href="/products/');
  });
});
