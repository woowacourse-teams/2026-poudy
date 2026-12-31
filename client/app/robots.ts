import type { MetadataRoute } from "next";

import { absoluteUrl, searchEnginesAllowed } from "@/lib/seo/site";

export default function robots(): MetadataRoute.Robots {
  if (!searchEnginesAllowed()) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }

  return {
    rules: {
      userAgent: "*",
      // 제품 목록(/products?…)은 조건을 조합해 끝없이 늘어나고 색인할 화면도 아니라 통째로 막고, 제품 상세만 연다.
      // 검색 화면은 noindex 를 읽어야 색인에서 빠지므로 여기서 막지 않는다.
      allow: ["/", "/products/"],
      // 검색 엔진에는 공개 화면만 제공하고, 브라우저가 사용하는 원본 API는
      // 협조적인 크롤러가 직접 순회하지 않도록 한다. robots.txt를 따르지 않는
      // 수집기는 별도의 rate limit·탐지 정책 대상이다.
      // /share 는 앱이 공유 텍스트를 들고 오는 경유 경로라 색인할 내용이 없다.
      // /inquiry 는 이미 noindex 인 문의 폼이며, ?from= 조합으로 URL 이 무한히 늘어나 크롤링 예산을 소모한다.
      disallow: ["/api/", "/inquiry", "/products", "/share/"],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
