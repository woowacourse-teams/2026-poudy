/**
 * @vitest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { SuggestEditLink } from "./SuggestEditLink";

const linkProps: Array<{ readonly href: unknown; readonly prefetch: unknown }> = [];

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

describe("SuggestEditLink", () => {
  it("자동 프리페치를 끄고 해당 제품의 정보 수정 제안 경로로 연결한다", () => {
    linkProps.length = 0;
    render(<SuggestEditLink productId={42} />);

    const link = screen.getByRole("link", { name: "정보가 다르다면 수정을 제안해 주세요" });
    expect(link).toHaveAttribute("href", "/inquiry/products/42");
    expect(link).toHaveAttribute("rel", "nofollow");
    expect(linkProps.at(-1)).toEqual({ href: "/inquiry/products/42", prefetch: false });
  });
});
