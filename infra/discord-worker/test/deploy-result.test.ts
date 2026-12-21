import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.ts";
import { webhookKeyFor } from "../src/routing.ts";
import { env, parseRequestBody, repository, user, webhookUrls } from "./helpers.ts";

const token = "test-notify-token";
const notifyEnv = { ...env, NOTIFY_TOKEN: token };

const report = {
  kind: "deploy-result",
  channel: "production",
  outcome: "success",
  runUrl: "https://github.test/woowacourse-teams/2026-poudy/actions/runs/1",
  repository: "woowacourse-teams/2026-poudy",
} as const;

async function send(payload: unknown) {
  let captured: { url: string; body: ReturnType<typeof parseRequestBody> } | undefined;

  globalThis.fetch = async (input, init) => {
    captured = { url: String(input), body: parseRequestBody(init) };

    return new Response(JSON.stringify({ id: "1" }), { status: 200 });
  };

  const response = await worker.fetch(
    new Request("https://worker.test/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }),
    notifyEnv,
  );

  return { response, captured };
}

test("운영 배포가 끝까지 돌면 운영 채널에 완료 한 줄을 보낸다", async () => {
  const { response, captured } = await send(report);

  assert.equal(response.status, 200);
  assert.ok(captured?.url.startsWith(webhookUrls.production));
  assert.equal(captured?.body.embeds[0]?.title, "✅ 운영 배포 완료");
  assert.equal(captured?.body.embeds[0]?.description, `[실행 기록 보기](${report.runUrl})`);
});

test("스테이징 배포가 실패하면 스테이징 채널에 실패를 보낸다", async () => {
  const { captured } = await send({ ...report, channel: "staging", outcome: "failure" });

  assert.ok(captured?.url.startsWith(webhookUrls.staging));
  assert.equal(captured?.body.embeds[0]?.title, "❌ 스테이징 배포 실패");
  assert.equal(captured?.body.embeds[0]?.color, 15548997);
});

test("배포 채널이 아닌 곳이나 모르는 결과는 받지 않는다", async () => {
  assert.equal((await send({ ...report, channel: "pr" })).response.status, 400);
  assert.equal((await send({ ...report, outcome: "skipped" })).response.status, 400);
});

test("Deploy 워크플로의 일반 workflow_run 알림은 보내지 않는다", () => {
  const run = {
    event: "push",
    conclusion: "skipped",
    name: "Deploy",
    path: ".github/workflows/deploy.yml",
    head_branch: "dev",
    head_sha: "abcdef123456",
    run_number: 1,
    run_attempt: 1,
    actor: user("alice"),
    html_url: "https://github.test/actions/1",
    created_at: "2026-08-10T00:00:00Z",
    updated_at: "2026-08-10T00:00:00Z",
  };
  const key = (workflow_run: typeof run) =>
    webhookKeyFor({ event: "workflow_run", payload: { action: "completed", workflow_run, repository } });

  assert.equal(key(run), undefined);
  assert.equal(key({ ...run, conclusion: "failure" }), undefined);
  assert.equal(key({ ...run, name: "Server CI", path: ".github/workflows/server-ci.yml" }), "DISCORD_WEBHOOK_STAGING");
});
