import { afterEach, describe, expect, it, vi } from "vitest";

import { runtimeSitemapResponse } from "@/lib/seo/sitemap-route";

afterEach(() => vi.unstubAllEnvs());

const entries = async () => [{ url: "https://poudy.site/categories", lastModified: "2026-12-01" }];

describe("runtime sitemap", () => {
  it("serves XML only where search engines may index the site", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");

    const response = await runtimeSitemapResponse("pages", entries);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<loc>https://poudy.site/categories</loc>");
  });

  it.each(["staging", "", "development"])("is hidden in %s", async (environment) => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", environment);
    const read = vi.fn(entries);

    const response = await runtimeSitemapResponse("pages", read);

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(read).not.toHaveBeenCalled();
  });
});
