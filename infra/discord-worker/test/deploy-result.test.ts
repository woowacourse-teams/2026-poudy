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
  stages: { backendImage: "success", backendDeploy: "success", frontendImage: "success", frontendDeploy: "success" },
  sha: "f0e483c1c9f89ccf171b2cb5dfaa58bccaba2a00",
  backendTag: "f0e483c1",
  frontendTag: "f0e483c1-50648294434-1",
  commitTitle: "fix : 새 계정 이미지 버킷을 제품 이미지 허용 주소에 추가",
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

test("배포가 끝까지 돌면 환경 채널에 완료와 태그를 알린다", async () => {
  const { response, captured } = await send(report);

  assert.equal(response.status, 200);
  assert.ok(captured?.url.startsWith(webhookUrls.production));
  const embed = captured?.body.embeds[0];
  assert.equal(embed?.title, "✅ [운영] 배포 완료");
  assert.match(embed?.description ?? "", /✅ 백엔드 배포\n✅ 프론트 이미지/);
  assert.deepEqual(
    embed?.fields?.map((field) => field.value),
    ["`f0e483c`", "`f0e483c1`", "`f0e483c1-50648294434-1`"],
  );
});

test("백엔드 배포가 실패하면 멈춘 단계와 되돌린 상태를 알린다", async () => {
  const { captured } = await send({
    ...report,
    channel: "staging",
    stages: { backendImage: "success", backendDeploy: "failure", frontendImage: "skipped", frontendDeploy: "skipped" },
  });

  assert.ok(captured?.url.startsWith(webhookUrls.staging));
  const embed = captured?.body.embeds[0];
  assert.equal(embed?.title, "❌ [스테이징] 배포 실패 · 백엔드 배포");
  assert.match(embed?.description ?? "", /백엔드는 이전 버전으로 되돌렸고, 프론트는 배포하지 않았습니다/);
  assert.match(embed?.description ?? "", /⏭️ 프론트 배포/);
  assert.equal(embed?.color, 15548997);
});

test("프론트 배포가 실패하면 백엔드는 새 버전이라고 알린다", async () => {
  const { captured } = await send({ ...report, stages: { ...report.stages, frontendDeploy: "failure" } });

  assert.equal(captured?.body.embeds[0]?.title, "❌ [운영] 배포 실패 · 프론트 배포");
  assert.match(
    captured?.body.embeds[0]?.description ?? "",
    /백엔드는 새 버전으로 떠 있고, 프론트는 이전 버전으로 되돌렸습니다/,
  );
});

test("배포 채널이 아닌 곳이나 모르는 단계 결과는 받지 않는다", async () => {
  assert.equal((await send({ ...report, channel: "pr" })).response.status, 400);
  assert.equal((await send({ ...report, stages: { ...report.stages, backendImage: "neutral" } })).response.status, 400);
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
