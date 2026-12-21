import { z } from "zod";

import { checkDeploymentHeartbeat, handleDeployment } from "./deployment.ts";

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
import { channelWebhookKey, hasValidNotifyToken, type NotifyPayload, notifySchema } from "./notify.ts";
import { assertNever, type WorkerEnv, webhookKeyFor } from "./routing.ts";
import {
  commitKey,
  mergeOutcome,
  type PullRequestMessage,
  pullRequestKey,
  readCommitPullRequest,
  readMessage,
  type WorkflowOutcome,
  writeCommitPullRequest,
  writeMessage,
} from "./workflow-group.ts";

export type { WorkerEnv } from "./routing.ts";

type WorkerHandler = {
  readonly fetch: (request: Request, env: WorkerEnv) => Promise<Response>;
  readonly scheduled: (_event: ScheduledController, env: WorkerEnv) => Promise<void>;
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

  if (["/deployment-notify", "/deployment-heartbeat", "/grafana-notify"].includes(new URL(request.url).pathname)) {
    return handleDeployment(request, env);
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
  const prKey = pullRequestKey(repository, pullRequest.number);
  const previous = await readMessage(env.WORKFLOW_RUNS, prKey);
  // 커밋을 푸시해도 KV 에 쓰지 않으므로 기록이 이전 커밋을 가리킬 수 있다. 그 커밋의 CI 결과를
  // 머지·리뷰 준비 알림에 싣지 않는다.
  const sameCommit = previous !== undefined && previous.head_sha === pullRequest.head.sha;
  const embed = pullRequestEmbed(payload, sameCommit ? previous.outcomes : []);

  // 알림을 보내지 않는 이벤트(푸시, 레이블, 제목 수정 등)에서는 KV 에 쓰지 않는다.
  // 무료 플랜의 쓰기는 하루 1,000번이라, 바뀐 것 없이 다시 쓰면 금방 바닥난다.
  // 새 커밋은 그 커밋의 CI 결과가 도착할 때 deliverWorkflowRun 이 이어 받는다.
  if (!embed) {
    return new Response("Ignored", { status: 200 });
  }

  // 머지나 리뷰 준비 같은 다음 소식은 새 메시지로 알린다. 수정만 하면 알림이 울리지 않는다.
  // 머지하지 않은 닫힘만은 새로 알리지 않고, "새로운 Pull Request" 라고 적힌 기존 메시지를
  // 조용히 고친다. KV 기록이 만료됐거나 메시지가 지워졌으면 그때만 새로 보낸다.
  const result = isUnmergedClose(payload)
    ? await closePullRequestMessage(target, embed, previous?.messageId)
    : await sendDiscordEmbed(target.url, embed);

  // 닫힘도 기록한다. 닫힐 때 도는 워크플로의 결과가 메시지를 고칠 때 닫힘 제목을 지켜야 한다.
  if (result.kind === "delivered" && result.messageId) {
    await writeMessage(env.WORKFLOW_RUNS, prKey, {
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

    // 닫힐 때 도는 워크플로(Release Tag 등)가 이 PR 메시지를 찾아오도록 커밋에 번호를 남긴다.
    if (payload.action === "closed") {
      await writeCommitPullRequest(env.WORKFLOW_RUNS, commitKey(repository, pullRequest.head.sha), pullRequest.number);
    }
  }

  return deliveryResponse(result, target.key);
}

// KV 에는 compare-and-swap 이 없다. 워크플로 두 개가 거의 동시에 끝나면 서로의 결과를
// 덮어쓸 수 있어, 쓰기 직전에 다시 읽어 그 사이 들어온 결과와 합친다.
async function mergeConcurrentOutcomes(
  env: WorkerEnv,
  prKey: string,
  own: { readonly outcomes: readonly WorkflowOutcome[]; readonly run: WorkflowRunPayload["workflow_run"] },
): Promise<readonly WorkflowOutcome[]> {
  const latest = await readMessage(env.WORKFLOW_RUNS, prKey);

  if (!latest || latest.head_sha !== own.run.head_sha) {
    return own.outcomes;
  }

  return (
    latest.outcomes
      // 이 요청이 처리한 워크플로는 방금 값이 최신이므로 덮어쓰지 않는다.
      .filter((outcome) => outcome.name !== own.run.name)
      .reduce((accumulated, outcome) => mergeOutcome(accumulated, outcome), own.outcomes)
  );
}

type PullRequestMessageLookup =
  | { readonly kind: "unlinked" }
  | { readonly kind: "superseded" }
  | { readonly kind: "missing" }
  | { readonly kind: "found"; readonly prKey: string; readonly stored: PullRequestMessage };

// workflow_run 이 실어 온 PR 번호로 PR 메시지 기록을 찾는다. 닫힐 때 도는 워크플로는
// pull_requests 가 비어 있어, 닫힐 때 커밋에 남겨 둔 번호로 찾는다.
// 그래도 못 찾으면 fork 에서 온 PR 이다. fork PR 은 받지 않으므로 알리지 않는다.
async function findPullRequestMessage(payload: WorkflowRunPayload, env: WorkerEnv): Promise<PullRequestMessageLookup> {
  const run = payload.workflow_run;
  const repository = payload.repository.full_name;

  // PR 이 이미 다른 커밋을 가리키면 새 푸시로 밀려난 이전 커밋의 결과다. 대개 취소된 결과다.
  if (run.pull_requests?.some((pullRequest) => pullRequest.head && pullRequest.head.sha !== run.head_sha)) {
    return { kind: "superseded" };
  }

  const linked = (run.pull_requests ?? []).flatMap((pullRequest) =>
    pullRequest.number === undefined ? [] : [pullRequest.number],
  );
  const numbers =
    linked.length > 0 ? linked : [await readCommitPullRequest(env.WORKFLOW_RUNS, commitKey(repository, run.head_sha))];

  // 한 커밋이 PR 여러 개에 걸리면 기록이 있는 PR 에 붙인다.
  for (const number of numbers) {
    if (number === undefined) {
      continue;
    }

    const prKey = pullRequestKey(repository, number);
    const stored = await readMessage(env.WORKFLOW_RUNS, prKey);

    if (stored) {
      return { kind: "found", prKey, stored };
    }
  }

  return numbers.some((number) => number !== undefined) ? { kind: "missing" } : { kind: "unlinked" };
}

function lowerBound(kept: string | undefined, fallback: string | undefined): { readonly head_run_created_at?: string } {
  const value = kept ?? fallback;

  return value ? { head_run_created_at: value } : {};
}

// 커밋을 푸시해도 KV 에는 쓰지 않으므로, 새 커밋은 그 커밋의 CI 결과가 처음 도착할 때 알게 된다.
// 같은 커밋이면 그대로 두고, 나중에 만들어진 워크플로가 다른 커밋이면 이전 결과를 비우고
// 그 커밋으로 옮긴다. 먼저 만들어진 워크플로가 다른 커밋이면 이전 커밋의 것이므로 버린다.
function followCommit(
  stored: PullRequestMessage,
  run: WorkflowRunPayload["workflow_run"],
): PullRequestMessage | undefined {
  if (stored.head_sha === run.head_sha) {
    return stored;
  }

  if (stored.head_run_created_at && run.created_at && run.created_at < stored.head_run_created_at) {
    return undefined;
  }

  return {
    ...stored,
    head_sha: run.head_sha,
    ...(run.created_at ? { head_run_created_at: run.created_at } : {}),
    outcomes: [],
  };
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

  const found = await findPullRequestMessage(payload, env);

  if (found.kind === "unlinked" || found.kind === "superseded") {
    return new Response("Ignored", { status: 200 });
  }

  // 붙일 PR 메시지를 찾지 못하면 그 워크플로만 따로 알린다.
  if (found.kind === "missing") {
    const embed = workflowRunEmbed(payload);

    return embed
      ? deliveryResponse(await sendDiscordEmbed(target.url, embed), target.key)
      : new Response("Ignored", { status: 200 });
  }

  const { prKey, stored } = found;
  const current = followCommit(stored, run);

  // 새 커밋이 올라온 뒤 늦게 도착한 이전 커밋의 결과로 PR 메시지를 되돌리지 않는다.
  if (!current) {
    return new Response("Ignored", { status: 200 });
  }

  const outcomes = mergeOutcome(current.outcomes, {
    name: run.name,
    conclusion: run.conclusion,
    html_url: run.html_url,
  });
  const updated = { ...current, outcomes };
  const embed = storedPullRequestEmbed(updated, payload);
  const edited = await editDiscordEmbed(target.url, current.messageId, embed);
  // 메시지가 지워졌으면 고칠 수 없으므로 새로 보낸다. 일시적 실패는 그대로 두어
  // 같은 내용이 두 번 올라가지 않게 한다.
  const result = edited.kind === "message-gone" ? await sendDiscordEmbed(target.url, embed) : edited;

  if (result.kind === "delivered") {
    await writeMessage(env.WORKFLOW_RUNS, prKey, {
      ...updated,
      messageId: result.messageId ?? updated.messageId,
      outcomes: await mergeConcurrentOutcomes(env, prKey, { outcomes, run }),
    });
  }

  return deliveryResponse(result, target.key);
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
  scheduled: (_event, env) => checkDeploymentHeartbeat(env),
} satisfies WorkerHandler;
