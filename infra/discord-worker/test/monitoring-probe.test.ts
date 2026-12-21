import assert from "node:assert/strict";
import test from "node:test";

import { monitoringHealthUrl, probeMonitoring } from "../src/monitoring-probe.ts";
import type { WorkerEnv } from "../src/routing.ts";
import { env, parseRequestBody, webhookUrls } from "./helpers.ts";

const minute = 60_000;

function fakeKv() {
  const store = new Map<string, string>();

  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  };
}

function probeEnv(kv: ReturnType<typeof fakeKv>): WorkerEnv {
  return { ...env, WORKFLOW_RUNS: kv as unknown as KVNamespace };
}

// Grafana 응답과 Discord 로 보낸 제목을 함께 흉내 낸다.
function stubFetch(grafanaUp: () => boolean) {
  const titles: string[] = [];

  globalThis.fetch = async (input, init) => {
    const url = String(input);

    if (url === monitoringHealthUrl) {
      return grafanaUp()
        ? new Response(JSON.stringify({ database: "ok" }), { status: 200 })
        : new Response("Bad Gateway", { status: 502 });
    }

    assert.equal(url.split("?")[0], webhookUrls.production.split("?")[0]);
    titles.push(parseRequestBody(init).embeds[0]?.title ?? "");

    return new Response(JSON.stringify({ id: "1" }), { status: 200 });
  };

  return titles;
}

test("Grafana 가 10분 넘게 응답하지 않으면 한 번만 알리고, 돌아오면 회복을 알린다", async () => {
  const kv = fakeKv();
  let up = false;
  const titles = stubFetch(() => up);
  const start = Date.now();

  await probeMonitoring(probeEnv(kv), start);
  await probeMonitoring(probeEnv(kv), start + 5 * minute);
  assert.deepEqual(titles, []);

  await probeMonitoring(probeEnv(kv), start + 10 * minute);
  await probeMonitoring(probeEnv(kv), start + 15 * minute);
  assert.deepEqual(titles, ["🚨 모니터링 서버 응답 없음"]);

  up = true;
  await probeMonitoring(probeEnv(kv), start + 20 * minute);
  assert.deepEqual(titles, ["🚨 모니터링 서버 응답 없음", "✅ 모니터링 서버 회복"]);
  assert.equal(kv.store.size, 0);
});

test("10분 안에 돌아온 짧은 끊김은 알리지 않는다", async () => {
  const kv = fakeKv();
  let up = false;
  const titles = stubFetch(() => up);
  const start = Date.now();

  await probeMonitoring(probeEnv(kv), start);
  up = true;
  await probeMonitoring(probeEnv(kv), start + 5 * minute);

  assert.deepEqual(titles, []);
  assert.equal(kv.store.size, 0);
});

test("정상일 때는 KV 에 쓰지 않는다", async () => {
  const kv = fakeKv();
  const titles = stubFetch(() => true);

  await probeMonitoring(probeEnv(kv), Date.now());

  assert.deepEqual(titles, []);
  assert.equal(kv.store.size, 0);
});
