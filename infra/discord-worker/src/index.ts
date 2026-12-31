import { z } from "zod";

import { type DiscordDeliveryResult, editDiscordEmbed, sendDiscordEmbed } from "./discord.ts";
import { deploymentStatusEmbed, workflowRunEmbed } from "./embeds/cicd.ts";
import {
  issueCommentEmbed,
  issueEmbed,
  isUnmergedClose,
  pullRequestEmbed,
  pullRequestReviewEmbed,
  storedPullRequestEmbed,
} from "./embeds/collaboration.ts";
import { discussionCommentEmbed, discussionEmbed, wikiEmbed } from "./embeds/community.ts";
import { deployResultEmbed } from "./embeds/deploy.ts";
import { seoReportEmbed } from "./embeds/seo.ts";
import type { DiscordEmbed } from "./embeds/shared.ts";
import {
  type ParsedGitHubEvent,
  type PullRequestPayload,
  parseGitHubEvent,
  type WorkflowRunPayload,
} from "./github-event.ts";
import { probeMonitoring } from "./monitoring-probe.ts";
import { channelWebhookKey, hasValidNotifyToken, type NotifyPayload, notifySchema } from "./notify.ts";
import { assertNever, type WorkerEnv, webhookKeyFor } from "./routing.ts";
import {
  DiscordWorkerState,
  mergePullRequestOutcome,
  readPullRequestMessage,
  updatePullRequestMessageId,
  writePullRequestMessage,
} from "./worker-state.ts";

export type { WorkerEnv } from "./routing.ts";
export { DiscordWorkerState };

type WorkerHandler = {
  readonly fetch: (request: Request, env: WorkerEnv) => Promise<Response>;
  readonly scheduled: (controller: ScheduledController, env: WorkerEnv, context: ExecutionContext) => Promise<void>;
};

type WebhookRequestParseResult =
  | { readonly kind: "response"; readonly response: Response }
  | { readonly kind: "parsed"; readonly parsedEvent: ParsedGitHubEvent };

const encoder = new TextEncoder();

async function handleRequest(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: "POST" },
    });
  }

  // GitHub Webhook 과 다른 자격으로 들어오므로 서명 검증보다 앞에서 갈라낸다.
  if (new URL(request.url).pathname === "/notify") {
    return handleNotify(request, env);
  }

  const githubSecret = env.GITHUB_WEBHOOK_SECRET;

  if (!githubSecret) {
    return new Response("Missing GitHub webhook secret", { status: 500 });
  }

  const parseResult = await parseWebhookRequest(request, githubSecret);

  switch (parseResult.kind) {
    case "response":
      return parseResult.response;
    case "parsed":
      return deliverParsedEvent(parseResult.parsedEvent, env);
    default:
      return assertNever(parseResult);
  }
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));

  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }

  return bytes;
}

async function hasValidSignature(body: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature?.startsWith("sha256=") || !/^[0-9a-f]{64}$/i.test(signature.slice(7))) {
    return false;
  }

  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);

  return crypto.subtle.verify("HMAC", key, hexToBytes(signature.slice(7)), encoder.encode(body));
}

function createEmbed(parsedEvent: ParsedGitHubEvent): DiscordEmbed | undefined {
  switch (parsedEvent.event) {
    case "pull_request":
      return pullRequestEmbed(parsedEvent.payload);
    case "pull_request_review":
      return pullRequestReviewEmbed(parsedEvent.payload);
    case "issues":
      return issueEmbed(parsedEvent.payload);
    case "issue_comment":
      return issueCommentEmbed(parsedEvent.payload);
    case "discussion":
      return discussionEmbed(parsedEvent.payload);
    case "discussion_comment":
      return discussionCommentEmbed(parsedEvent.payload);
    case "gollum":
      return wikiEmbed(parsedEvent.payload);
    // PR 에서 도는 CI 는 deliverWorkflowRun 이 PR 메시지에 붙인다. 여기까지 오는 것은
    // 머지된 뒤 도는 워크플로뿐이라 그대로 알린다.
    case "workflow_run":
      return workflowRunEmbed(parsedEvent.payload);
    case "deployment_status":
      return deploymentStatusEmbed(parsedEvent.payload);
    default:
      return assertNever(parsedEvent);
  }
}

async function parseWebhookRequest(request: Request, githubSecret: string): Promise<WebhookRequestParseResult> {
  const body = await request.text();
  const signature = request.headers.get("X-Hub-Signature-256");

  if (!(await hasValidSignature(body, signature, githubSecret))) {
    return {
      kind: "response",
      response: new Response("Invalid signature", { status: 401 }),
    };
  }

  const event = request.headers.get("X-GitHub-Event");

  if (!event) {
    return { kind: "response", response: new Response("Missing GitHub event", { status: 400 }) };
  }

  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(body);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        kind: "response",
        response: new Response("Invalid JSON", { status: 400 }),
      };
    }
    throw error;
  }

  let parsedEvent: ParsedGitHubEvent | undefined;
  try {
    parsedEvent = parseGitHubEvent(event, rawPayload);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {
        kind: "response",
        response: new Response("Invalid GitHub payload", { status: 400 }),
      };
    }
    throw error;
  }

  if (!parsedEvent) {
    return {
      kind: "response",
      response: new Response("Ignored", { status: 200 }),
    };
  }

  return { kind: "parsed", parsedEvent };
}

function deliveryResponse(result: DiscordDeliveryResult, webhookKey: string): Response {
  switch (result.kind) {
    case "delivered":
      return new Response("Delivered", { status: 200 });
    // 재전송해도 같은 결과이므로 GitHub 재시도를 유도하지 않는다.
    case "invalid-webhook-url":
      console.error(`Invalid Discord webhook URL: ${webhookKey}`);
      return new Response("Invalid Discord webhook URL", { status: 200 });
    case "rate-limited":
      console.error(`Discord rate limited: ${webhookKey}`, result.retryAfterSeconds);
      return new Response("Discord rate limited", { status: 200 });
    // 여기까지 왔다면 새로 보내는 것도 실패한 것이다. 재시도로 풀리지 않는다.
    case "message-gone":
      console.error(`Discord message gone: ${webhookKey}`);
      return new Response("Discord message gone", { status: 200 });
    case "failed":
      return new Response("Discord delivery failed", { status: 502 });
    default:
      return assertNever(result);
  }
}

type WebhookTarget = { readonly url: string; readonly key: string };

// 고칠 메시지가 없으면 닫힘을 새로 알린다. deliverWorkflowRun 과 같은 흐름이다.
async function closePullRequestMessage(
  target: WebhookTarget,
  embed: DiscordEmbed,
  messageId: string | undefined,
): Promise<DiscordDeliveryResult> {
  if (!messageId) {
    return sendDiscordEmbed(target.url, embed);
  }

  const edited = await editDiscordEmbed(target.url, messageId, embed);

  return edited.kind === "message-gone" ? sendDiscordEmbed(target.url, embed) : edited;
}

// PR 알림을 보낸 뒤, 그 PR 에서 도는 CI 가 찾아올 수 있도록 message_id 를 남긴다.
async function deliverPullRequest(
  payload: PullRequestPayload,
  target: WebhookTarget,
  env: WorkerEnv,
): Promise<Response> {
  const pullRequest = payload.pull_request;
  const repository = payload.repository.full_name;
  const previous = await readPullRequestMessage(env.WORKER_STATE, repository, pullRequest.number);
  // 커밋을 푸시해도 알림이 없으면 쓰지 않으므로 기록이 이전 커밋을 가리킬 수 있다. 그 커밋의 CI 결과를
  // 머지·리뷰 준비 알림에 싣지 않는다.
  const sameCommit = previous !== undefined && previous.head_sha === pullRequest.head.sha;
  const embed = pullRequestEmbed(payload, sameCommit ? previous.outcomes : []);

  // 알림을 보내지 않는 이벤트(푸시, 레이블, 제목 수정 등)에서는 상태 저장소를 건드리지 않는다.
  // 새 커밋은 그 커밋의 CI 결과가 도착할 때 deliverWorkflowRun 이 이어 받는다.
  if (!embed) {
    return new Response("Ignored", { status: 200 });
  }

  // 머지나 리뷰 준비 같은 다음 소식은 새 메시지로 알린다. 수정만 하면 알림이 울리지 않는다.
  // 머지하지 않은 닫힘만은 새로 알리지 않고, "새로운 Pull Request" 라고 적힌 기존 메시지를
  // 조용히 고친다. 기록이 만료됐거나 메시지가 지워졌으면 그때만 새로 보낸다.
  const result = isUnmergedClose(payload)
    ? await closePullRequestMessage(target, embed, previous?.messageId)
    : await sendDiscordEmbed(target.url, embed);

  // 닫힘도 기록한다. 닫힐 때 도는 워크플로의 결과가 메시지를 고칠 때 닫힘 제목을 지켜야 한다.
  if (result.kind === "delivered" && result.messageId) {
    await writePullRequestMessage(env.WORKER_STATE, repository, {
      messageId: result.messageId,
      number: pullRequest.number,
      title_line: embed.title,
      color: embed.color,
      title: pullRequest.title,
      body: pullRequest.body ?? null,
      html_url: pullRequest.html_url,
      head_ref: pullRequest.head.ref,
      base_ref: pullRequest.base.ref,
      head_sha: pullRequest.head.sha,
      // 알림 시점보다 먼저 만들어진 다른 커밋의 워크플로는 이전 커밋의 것이므로 버리게 한다.
      ...lowerBound(sameCommit ? previous.head_run_created_at : undefined, pullRequest.updated_at),
      // 새 커밋이 올라오면 이전 CI 결과는 더 이상 유효하지 않다.
      outcomes: sameCommit ? previous.outcomes : [],
    });
  }

  return deliveryResponse(result, target.key);
}

function lowerBound(kept: string | undefined, fallback: string | undefined): { readonly head_run_created_at?: string } {
  const value = kept ?? fallback;

  return value ? { head_run_created_at: value } : {};
}

async function patchOrRepostPullRequest(
  message: { readonly number: number; readonly messageId: string },
  embed: DiscordEmbed,
  ctx: { readonly target: WebhookTarget; readonly env: WorkerEnv; readonly repo: string },
): Promise<Response> {
  const edited = await editDiscordEmbed(ctx.target.url, message.messageId, embed);
  // 메시지가 지워졌으면 고칠 수 없으므로 새로 보낸다. 일시적 실패는 그대로 두어
  // 같은 내용이 두 번 올라가지 않게 한다.
  const result = edited.kind === "message-gone" ? await sendDiscordEmbed(ctx.target.url, embed) : edited;

  if (edited.kind === "message-gone" && result.kind === "delivered" && result.messageId) {
    await updatePullRequestMessageId(ctx.env.WORKER_STATE, {
      repo: ctx.repo,
      number: message.number,
      messageId: result.messageId,
    });
  }

  return deliveryResponse(result, ctx.target.key);
}

// PR 에서 도는 CI 는 별도 알림을 만들지 않고 그 PR 메시지의 CI 줄만 고친다.
async function deliverWorkflowRun(
  payload: WorkflowRunPayload,
  target: WebhookTarget,
  env: WorkerEnv,
): Promise<Response> {
  const run = payload.workflow_run;

  if (payload.action !== "completed") {
    return new Response("Ignored", { status: 200 });
  }

  // PR 이 이미 다른 커밋을 가리키면 새 푸시로 밀려난 이전 커밋의 결과다. 대개 취소된 결과다.
  if (run.pull_requests?.some((pullRequest) => pullRequest.head && pullRequest.head.sha !== run.head_sha)) {
    return new Response("Ignored", { status: 200 });
  }

  const repository = payload.repository.full_name;
  const numbers = (run.pull_requests ?? []).flatMap((pullRequest) =>
    pullRequest.number === undefined ? [] : [pullRequest.number],
  );
  const merged = await mergePullRequestOutcome(env.WORKER_STATE, {
    repo: repository,
    numbers,
    headSha: run.head_sha,
    runCreatedAt: run.created_at,
    outcome: { name: run.name, conclusion: run.conclusion, html_url: run.html_url },
  });

  if (merged.kind === "unlinked" || merged.kind === "superseded") {
    return new Response("Ignored", { status: 200 });
  }

  // 붙일 PR 메시지를 찾지 못하면 그 워크플로만 따로 알린다.
  if (merged.kind === "missing") {
    const embed = workflowRunEmbed(payload);

    return embed
      ? deliveryResponse(await sendDiscordEmbed(target.url, embed), target.key)
      : new Response("Ignored", { status: 200 });
  }

  return patchOrRepostPullRequest(merged.message, storedPullRequestEmbed(merged.message, payload), {
    target,
    env,
    repo: repository,
  });
}

async function deliverParsedEvent(parsedEvent: ParsedGitHubEvent, env: WorkerEnv): Promise<Response> {
  const webhookKey = webhookKeyFor(parsedEvent);

  if (!webhookKey) {
    return new Response("Ignored", { status: 200 });
  }

  const webhookUrl = env[webhookKey];

  if (!webhookUrl) {
    return new Response(`Missing Discord webhook: ${webhookKey}`, {
      status: 500,
    });
  }

  const target = { url: webhookUrl, key: webhookKey };

  if (parsedEvent.event === "pull_request") {
    return deliverPullRequest(parsedEvent.payload, target, env);
  }

  // PR 채널로 가는 workflow_run 만 PR 메시지에 붙인다. 머지 후 도는 것은 그대로 보낸다.
  if (parsedEvent.event === "workflow_run" && webhookKey === "DISCORD_WEBHOOK_PR_UPDATE") {
    return deliverWorkflowRun(parsedEvent.payload, target, env);
  }

  const embed = createEmbed(parsedEvent);

  if (!embed) {
    return new Response("Ignored", { status: 200 });
  }

  return deliveryResponse(await sendDiscordEmbed(webhookUrl, embed), webhookKey);
}

function notifyEmbed(payload: NotifyPayload): DiscordEmbed {
  switch (payload.kind) {
    case "seo-report":
      return seoReportEmbed(payload);
    case "deploy-result":
      return deployResultEmbed(payload);
    default:
      return assertNever(payload);
  }
}

// GitHub Webhook 이 실어 오지 않는 소식을 워크플로가 직접 보내는 자리다.
// Discord Webhook URL 은 이 Worker 만 알고, 쏘는 쪽은 채널 이름만 고른다.
async function handleNotify(request: Request, env: WorkerEnv): Promise<Response> {
  const notifyToken = env.NOTIFY_TOKEN;

  if (!notifyToken) {
    return new Response("Missing notify token", { status: 500 });
  }

  if (!(await hasValidNotifyToken(request.headers.get("Authorization"), notifyToken))) {
    return new Response("Invalid token", { status: 401 });
  }

  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const parsed = notifySchema.safeParse(rawPayload);

  if (!parsed.success) {
    return new Response("Invalid notify payload", { status: 400 });
  }

  const webhookKey = channelWebhookKey(parsed.data.channel);
  const webhookUrl = env[webhookKey];

  if (typeof webhookUrl !== "string" || !webhookUrl) {
    return new Response(`Missing Discord webhook: ${webhookKey}`, { status: 500 });
  }

  return deliveryResponse(await sendDiscordEmbed(webhookUrl, notifyEmbed(parsed.data)), webhookKey);
}

export default {
  fetch: handleRequest,
  // wrangler.toml 의 cron 이 5분마다 부른다.
  scheduled: async (_controller, env) => probeMonitoring(env),
} satisfies WorkerHandler;
