/**
 * @vitest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { InquiryButton } from "./InquiryButton";

const push = vi.fn();
const linkProps: Array<{ readonly href: unknown; readonly prefetch: unknown }> = [];

vi.mock("next/navigation", () => ({
  usePathname: () => "/products",
  useRouter: () => ({ push }),
}));

vi.mock("next/link", () => ({
  default: ({ href, prefetch, children, ...rest }: ComponentProps<"a"> & { readonly prefetch?: boolean }) => {
    linkProps.push({ href, prefetch });
    return (
      <a href={typeof href === "string" ? href : String(href)} {...rest}>
        {children}
      </a>
    );
  },
}));

describe("InquiryButton", () => {
  it("자동 프리페치를 끄고 현재 경로로 링크를 만든다", () => {
    linkProps.length = 0;
    render(<InquiryButton lift="bottom-navigation" />);

    const link = screen.getByRole("link", { name: "문의하기" });
    expect(link).toHaveAttribute("href", "/inquiry?from=%2Fproducts");
    expect(link).toHaveAttribute("rel", "nofollow");
    expect(linkProps.at(-1)).toEqual({ href: "/inquiry?from=%2Fproducts", prefetch: false });
  });

  it("클릭 시 현재 검색 조건을 포함해 이동하고, 보조 키가 눌리면 새 탭 기본 동작을 유지한다", async () => {
    push.mockClear();
    window.history.replaceState(null, "", "/products?categoryId=1");
    render(<InquiryButton lift="bottom-navigation" />);

    const link = screen.getByRole("link", { name: "문의하기" });
    const user = userEvent.setup();

    await user.keyboard("{Meta>}");
    await user.click(link);
    await user.keyboard("{/Meta}");
    expect(push).not.toHaveBeenCalled();

    await user.click(link);
    expect(push).toHaveBeenCalledWith("/inquiry?from=%2Fproducts%3FcategoryId%3D1");
  });
});
