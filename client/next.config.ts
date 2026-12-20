import path from "node:path";

import type { NextConfig } from "next";

/*
 * EC2 는 standalone 산출물을 그대로 띄우지만, Vercel 은 자체 산출물을 만든다.
 * 두 곳의 방식이 달라 배포 대상에 따라 갈라 준다.
 */
const isVercel = Boolean(process.env.VERCEL);

const nextConfig: NextConfig = {
  ...(isVercel
    ? {}
    : {
        output: "standalone" as const,
        // 공유 API 스키마가 client/ 밖의 common/ 에 있다. 추적 기준을 저장소 루트로
        // 올리지 않으면 빌드 산출물에서 common 이 빠진다.
        outputFileTracingRoot: path.join(__dirname, ".."),
      }),

  // 공유 API 스키마 패키지(@poudy/api)는 워크스페이스 링크를 따라가면 client/ 밖의 common/ 에 있다.
  // root 를 저장소 루트로 올리지 않으면 Turbopack 이 client/ 밖을 읽지 못한다. EC2 빌드는
  // outputFileTracingRoot 가 이 역할을 대신했지만, Vercel 빌드에는 그 설정이 없어 스키마를
  // 불러오지 못했다.
  turbopack: {
    root: path.join(__dirname, ".."),
  },

  // Client CI 의 preview 빌드는 같은 커밋의 타입 검사를 Client checks 가 따로 하므로 건너뛴다.
  // 운영 빌드에는 이 값을 주지 않아 타입 오류가 있으면 빌드가 멈춘다.
  typescript: {
    ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === "true",
  },

  // 제품 이미지는 S3 에서 온다. 허용 목록에 없는 주소는 next/image 가 런타임에 막는다.
  images: {
    // EC2의 이미지 변환 부담과 Vercel의 최적화 사용량을 줄이기 위해 변환을 건너뛴다.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "poudy-storage.s3.ap-northeast-2.amazonaws.com",
        pathname: "/poudy/**",
      },
      // 계정 이전(#1342) 전 버킷. 저장된 이미지 주소를 모두 새 버킷으로 바꾼 뒤 뺀다.
      {
        protocol: "https",
        hostname: "techcourse-project-2026.s3.ap-northeast-2.amazonaws.com",
        pathname: "/poudy/**",
      },
    ],
  },

  // PostHog 로 바로 보내면 광고 차단기가 요청을 막아 이벤트가 유실된다.
  // 같은 출처의 /ingest 로 받아 넘기면 차단 목록에 걸리지 않는다.
  async rewrites() {
    return [
      // SDK 와 설정은 자산 도메인에서 받는다.
      { source: "/ingest/static/:path*", destination: "https://us-assets.i.posthog.com/static/:path*" },
      { source: "/ingest/array/:path*", destination: "https://us-assets.i.posthog.com/array/:path*" },
      // 이벤트는 수집 도메인으로 보낸다.
      { source: "/ingest/:path*", destination: "https://us.i.posthog.com/:path*" },
    ];
  },

  async redirects() {
    return [
      { source: "/routine/:path*", destination: "/routines/:path*", permanent: true },
      // 루틴 탭의 '내 루틴 / 둘러보기' 탭을 한 화면(/routines)으로 합쳤다. 옛 둘러보기 주소의 정렬(?sort=)은 그대로 넘어간다.
      { source: "/routines/feed", destination: "/routines", permanent: true },
      // 댓글 화면을 없애고 상세 안에서 읽고 쓴다. 옛 댓글 주소와 로그인 복귀 주소는 상세의 댓글 자리로 보낸다.
      { source: "/routines/:routineId(\\d+)/comments", destination: "/routines/:routineId#comments", permanent: true },
      // 위시리스트 화면을 뺐다(#1240). 옛 링크와 앱의 바로가기가 빈 화면에 닿지 않게 마이페이지로 보낸다.
      // 서버의 위시리스트는 남아 있어 화면을 되살릴 수 있으므로, 브라우저가 기억하지 않도록 임시 이동으로 둔다.
      { source: "/my-page/wishlist", destination: "/my-page", permanent: false },
      // 마이페이지 아래로 옮기기 전의 옛 주소. 이미 설치된 앱의 옛 바로가기는 /saved 로 온다.
      { source: "/wishlist", destination: "/my-page", permanent: false },
      { source: "/saved", destination: "/my-page", permanent: false },
      // 선반이 파우치로 이름을 바꾸며 주소도 옮겨 갔다. 옛 주소의 북마크와 앱 링크를 새 주소로 보낸다.
      { source: "/shelf/:path*", destination: "/pouch/:path*", permanent: true },
    ];
  },

  async headers() {
    if (process.env.NEXT_PUBLIC_ENVIRONMENT !== "production") return [];

    return [
      "/",
      "/brands",
      "/brands/:brandId",
      "/categories",
      "/categories/:categoryId",
      "/products/:productId",
      "/ingredients/:ingredientId",
      "/curations/:curationId",
    ].map((source) => ({
      source,
      headers: [{ key: "Link", value: '</llms.txt>; rel="describedby"' }],
    }));
  },

  // 이벤트 수집 주소가 /i/v0/e/ 처럼 슬래시로 끝난다.
  // 기본 동작대로 슬래시를 떼면 요청이 리다이렉트되어 실패한다.
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
