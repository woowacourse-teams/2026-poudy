import { appendFile, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const INDEXNOW_ENDPOINT = "https://searchadvisor.naver.com/indexnow";
const SEARCH_CONSOLE_API = "https://www.googleapis.com/webmasters/v3/sites";
const URLS_PER_REQUEST = 10000;
const KEY_FILE = /^([0-9a-f]{32})\.txt$/;
const BULK_MIN_URLS = 500;
const BULK_RATIO = 0.1;
const BULK_ACTIONS = ["hold", "send", "snapshot"];

const unescapeXml = (value) =>
  value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

const tagValue = (xml, name) =>
  xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1]?.trim();

export function sitemapLocations(xml) {
  return [...xml.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)].map(([, body]) =>
    unescapeXml(tagValue(body, "loc")),
  );
}

export function sitemapEntries(xml, sitemap) {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
    url: unescapeXml(tagValue(body, "loc")),
    lastmod: tagValue(body, "lastmod") ?? "",
    sitemap,
  }));
}

/** 이전 실행 때와 견줘 새로 생기거나 lastmod 가 바뀐 URL. 이전 기록이 없으면 전부다. */
export function changedEntries(previous, entries) {
  return entries.filter(({ url, lastmod }) => previous[url] !== lastmod);
}

/**
 * 바뀐 URL 에 다시 보낼 하위 사이트맵(예: products → /sitemap-products.xml)의 URL 을 모두 더한다.
 * 이름이 없으면 바뀐 URL 을 그대로 두고, 맞는 하위 사이트맵이 없으면 거절한다.
 */
export function withResent(changed, entries, name) {
  if (!name) return changed;
  const pathname = `/sitemap-${name}.xml`;
  const resent = entries.filter(
    ({ sitemap }) => new URL(sitemap).pathname === pathname,
  );
  if (resent.length === 0)
    throw new Error(`다시 보낼 하위 사이트맵 ${pathname} 이 없습니다.`);
  const urls = new Set(changed.map(({ url }) => url));
  return [...changed, ...resent.filter(({ url }) => !urls.has(url))];
}

export function changedSitemaps(entries) {
  return [...new Set(entries.map(({ sitemap }) => sitemap))];
}

/** 한 번에 보내도 되는 바뀐 URL 수. 사이트맵 거의 전체가 바뀌면 실제 변경보다 lastmod 계산을 의심한다. */
export function bulkLimit(total) {
  return Math.max(BULK_MIN_URLS, Math.ceil(total * BULK_RATIO));
}

/** hold: 기준을 넘으면 네이버에 보내지 않는다. send: 확인했으니 보낸다. snapshot: 보내지 않고 기록만 새로 남긴다. */
export function bulkDecision(changedCount, total, action) {
  if (!BULK_ACTIONS.includes(action))
    throw new Error(`알 수 없는 대량 전송 처리 방식입니다: ${action}`);
  if (action === "snapshot") return "snapshot";
  if (changedCount <= bulkLimit(total)) return "send";
  if (action === "send") return "send";
  return "hold";
}

export function chunks(items, size) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

async function indexNowKey() {
  const keys = (await readdir(path.join(root, "client/public")))
    .map((name) => name.match(KEY_FILE)?.[1])
    .filter(Boolean);
  if (keys.length !== 1)
    throw new Error(
      `client/public 에서 IndexNow 키 파일을 하나로 찾지 못했습니다: ${keys.length}개`,
    );
  return keys[0];
}

async function fetchText(url) {
  const response = await fetch(url, { redirect: "error" });
  if (!response.ok) throw new Error(`${url} 응답이 ${response.status} 입니다.`);
  return response.text();
}

async function keyServed(siteUrl, key) {
  const response = await fetch(new URL(`/${key}.txt`, siteUrl), {
    redirect: "error",
  });
  if (!response.ok) return false;
  return (await response.text()).trim() === key;
}

async function siteEntries(siteUrl) {
  const locations = sitemapLocations(
    await fetchText(new URL("/sitemap.xml", siteUrl)),
  );
  if (locations.length === 0)
    throw new Error("사이트맵 인덱스에 하위 사이트맵이 없습니다.");
  const sitemaps = await Promise.all(
    locations.map(async (location) => ({
      location,
      entries: sitemapEntries(await fetchText(location), location),
    })),
  );
  const empty = sitemaps.find(({ entries }) => entries.length === 0);
  if (empty) throw new Error(`${empty.location} 에 URL 이 없습니다.`);
  const entries = sitemaps.flatMap(({ entries }) => entries);
  const foreign = entries.find(({ url }) => new URL(url).host !== siteUrl.host);
  if (foreign)
    throw new Error(`사이트 밖 URL 이 사이트맵에 있습니다: ${foreign.url}`);
  return entries;
}

async function readSnapshot(file) {
  return readFile(file, "utf8").then(JSON.parse, (error) => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
}

async function submitIndexNow(siteUrl, key, urls) {
  const responses = await Promise.all(
    chunks(urls, URLS_PER_REQUEST).map((urlList) =>
      fetch(INDEXNOW_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          host: siteUrl.host,
          key,
          keyLocation: new URL(`/${key}.txt`, siteUrl).toString(),
          urlList,
        }),
      }),
    ),
  );
  const failed = responses.find(
    ({ status }) => status !== 200 && status !== 202,
  );
  if (failed)
    throw new Error(
      `IndexNow 가 ${failed.status} 로 거절했습니다: ${await failed.text()}`,
    );
}

async function submitSitemaps(siteUrl, accessToken, sitemaps) {
  const property = encodeURIComponent(`sc-domain:${siteUrl.hostname}`);
  const responses = await Promise.all(
    sitemaps.map((sitemap) =>
      fetch(
        `${SEARCH_CONSOLE_API}/${property}/sitemaps/${encodeURIComponent(sitemap)}`,
        { method: "PUT", headers: { Authorization: `Bearer ${accessToken}` } },
      ),
    ),
  );
  const failed = responses.find(({ ok }) => !ok);
  if (failed)
    throw new Error(
      `Search Console 이 사이트맵 제출을 ${failed.status} 로 거절했습니다: ${await failed.text()}`,
    );
}

async function saveSnapshot(file, entries) {
  await writeFile(
    file,
    JSON.stringify(
      Object.fromEntries(entries.map(({ url, lastmod }) => [url, lastmod])),
    ),
  );
}

async function summarize(lines) {
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}

async function notifyGoogle(siteUrl, sitemaps) {
  const accessToken = process.env.GOOGLE_ACCESS_TOKEN;
  if (process.env.GOOGLE_AUTH_FAILED === "true")
    return {
      line: "- 구글: 인증에 실패해 사이트맵을 제출하지 않았습니다.",
      failed: true,
    };
  if (!accessToken) {
    console.log("::warning::구글 인증 정보가 없어 사이트맵 제출을 건너뜁니다.");
    return {
      line: "- 구글: 인증 정보가 없어 사이트맵을 제출하지 않았습니다.",
      failed: false,
    };
  }
  return submitSitemaps(siteUrl, accessToken, sitemaps).then(
    () => ({
      line: "- 구글: Search Console 에 바뀐 사이트맵을 제출했습니다.",
      failed: false,
    }),
    (error) => ({ line: `- 구글: ${error.message}`, failed: true }),
  );
}

async function notifyNaver(siteUrl, key, urls) {
  if (!(await keyServed(siteUrl, key))) {
    console.log("::warning::운영에 IndexNow 키 파일이 없어 건너뜁니다.");
    return {
      line: `- 네이버: 운영에 키 파일 /${key}.txt 가 아직 없어 보내지 않았습니다. 다음 실행에서 다시 보냅니다.`,
      failed: false,
      sent: false,
    };
  }
  return submitIndexNow(siteUrl, key, urls).then(
    () => ({
      line: "- 네이버: IndexNow 로 바뀐 URL 을 보냈습니다.",
      failed: false,
      sent: true,
    }),
    (error) => ({
      line: `- 네이버: ${error.message}`,
      failed: true,
      sent: false,
    }),
  );
}

/**
 * 기록은 네이버에 보냈을 때만 남긴다. 구글 제출은 다시 읽어 달라는 신호일 뿐이라 한 번 놓쳐도
 * 구글이 사이트맵을 스스로 다시 읽지만, 네이버는 URL 을 보내야만 안다.
 */
async function main() {
  const siteUrl = new URL(process.env.SITE_URL);
  const snapshot = process.env.SNAPSHOT;
  const dryRun = process.env.DRY_RUN === "true";
  const key = await indexNowKey();
  const entries = await siteEntries(siteUrl);
  const resend = process.env.RESEND_SITEMAP?.trim() ?? "";
  const changed = withResent(
    changedEntries(await readSnapshot(snapshot), entries),
    entries,
    resend,
  );
  const urls = changed.map(({ url }) => url);
  const sitemaps = changedSitemaps(changed);
  const limit = bulkLimit(entries.length);
  const decision = bulkDecision(
    urls.length,
    entries.length,
    process.env.BULK_ACTION || "hold",
  );
  const lines = [
    "### 검색 엔진 알림",
    "",
    `- 사이트맵 URL: ${entries.length}개`,
    ...(resend
      ? [`- 전체를 다시 보낼 하위 사이트맵: sitemap-${resend}.xml`]
      : []),
    `- 바뀐 URL: ${urls.length}개 (한 번에 보내는 기준 ${limit}개)`,
    ...urls.slice(0, 20).map((url) => `  - ${url}`),
    `- 바뀐 사이트맵: ${sitemaps.join(", ") || "없음"}`,
  ];

  if (dryRun) {
    await summarize([
      ...lines,
      `- 판정: ${decision}`,
      "- 시험 실행이라 보내지 않았습니다.",
    ]);
    return;
  }
  if (decision === "snapshot") {
    await saveSnapshot(snapshot, entries);
    await summarize([
      ...lines,
      "- 기록만 새로 남기고 검색 엔진에는 보내지 않았습니다.",
    ]);
    return;
  }
  if (urls.length === 0) {
    await saveSnapshot(snapshot, entries);
    await summarize(lines);
    return;
  }
  if (decision === "hold") {
    const google = await notifyGoogle(siteUrl, sitemaps);
    const naver = `- 네이버: 바뀐 URL 이 기준 ${limit}개를 넘어 보내지 않았습니다. 원인을 확인한 뒤 수동 실행에서 send 나 snapshot 을 고르세요.`;
    await summarize([...lines, google.line, naver]);
    console.log(`::error::${naver.slice(2)}`);
    if (google.failed) console.log(`::error::${google.line.slice(2)}`);
    process.exitCode = 1;
    return;
  }

  const [google, naver] = await Promise.all([
    notifyGoogle(siteUrl, sitemaps),
    notifyNaver(siteUrl, key, urls),
  ]);
  if (naver.sent) await saveSnapshot(snapshot, entries);
  await summarize([...lines, google.line, naver.line]);
  const failures = [google, naver].filter(({ failed }) => failed);
  if (failures.length === 0) return;
  failures.forEach(({ line }) => console.log(`::error::${line.slice(2)}`));
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
