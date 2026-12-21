import { describe, expect, it } from "vitest";

import nextConfig from "@/next.config";

describe("next.config", () => {
  // EC2 프론트 호스트는 이미지 변환을 하지 않는다. 켜지면 /_next/image 가 CPU 와 메모리를 쓴다.
  it("keeps image optimization disabled", () => {
    expect(nextConfig.images?.unoptimized).toBe(true);
  });
});
