import assert from "node:assert/strict";
import test from "node:test";

import { monitoringHealthUrl, probeMonitoring } from "../src/monitoring-probe.ts";
import type { WorkerEnv } from "../src/routing.ts";
import { env, parseRequestBody, webhookUrls } from "./helpers.ts";
import { createTestWorkerState } from "./state-helper.ts";

const minute = 60_000;

function probeEnv(state: ReturnType<typeof createTestWorkerState>): WorkerEnv {
  return { ...env, WORKER_STATE: state.namespace };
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
  const state = createTestWorkerState();
  let up = false;
  const titles = stubFetch(() => up);
  const start = Date.now();

  await probeMonitoring(probeEnv(state), start);
  await probeMonitoring(probeEnv(state), start + 5 * minute);
  assert.deepEqual(titles, []);

  await probeMonitoring(probeEnv(state), start + 10 * minute);
  await probeMonitoring(probeEnv(state), start + 15 * minute);
  assert.deepEqual(titles, ["🚨 모니터링 서버 응답 없음"]);

  up = true;
  await probeMonitoring(probeEnv(state), start + 20 * minute);
  assert.deepEqual(titles, ["🚨 모니터링 서버 응답 없음", "✅ 모니터링 서버 회복"]);
  assert.equal(await state.readOps("ops:monitoring-down"), undefined);
});

test("10분 안에 돌아온 짧은 끊김은 알리지 않는다", async () => {
  const state = createTestWorkerState();
  let up = false;
  const titles = stubFetch(() => up);
  const start = Date.now();

  await probeMonitoring(probeEnv(state), start);
  up = true;
  await probeMonitoring(probeEnv(state), start + 5 * minute);

  assert.deepEqual(titles, []);
  assert.equal(await state.readOps("ops:monitoring-down"), undefined);
});

test("정상일 때는 상태 저장소에 쓰지 않는다", async () => {
  const state = createTestWorkerState();
  const titles = stubFetch(() => true);

  await probeMonitoring(probeEnv(state), Date.now());

  assert.deepEqual(titles, []);
  assert.equal(state.writes.length, 0);
});
