import type { ParsedGitHubEvent } from "./github-event.ts";

export type WorkerEnv = {
  readonly GITHUB_WEBHOOK_SECRET?: string;
  // GitHub 밖에서 /notify 로 보내는 알림의 자격. 웹훅 검증 시크릿과 용도를 나눠
  // 하나가 새어도 다른 경로에 번지지 않게 한다.
  readonly NOTIFY_TOKEN?: string;
  readonly DEPLOY_NOTIFY_TOKEN?: string;
  // 커밋별 워크플로 결과와 Discord message_id 를 담는다. 없으면 워크플로마다 새 메시지를 보낸다.
  readonly WORKFLOW_RUNS?: KVNamespace;
  readonly DISCORD_WEBHOOK_ISSUE_UPDATE?: string;
  readonly DISCORD_WEBHOOK_PR_UPDATE?: string;
  readonly DISCORD_WEBHOOK_STAGING?: string;
  readonly DISCORD_WEBHOOK_PRODUCTION?: string;
  readonly DISCORD_WEBHOOK_WIKI_UPDATE?: string;
};

type WebhookKey = Exclude<
  keyof WorkerEnv,
  "GITHUB_WEBHOOK_SECRET" | "NOTIFY_TOKEN" | "DEPLOY_NOTIFY_TOKEN" | "WORKFLOW_RUNS"
>;

const webhookKeys = {
  issueUpdate: "DISCORD_WEBHOOK_ISSUE_UPDATE",
  prUpdate: "DISCORD_WEBHOOK_PR_UPDATE",
  staging: "DISCORD_WEBHOOK_STAGING",
  production: "DISCORD_WEBHOOK_PRODUCTION",
  wikiUpdate: "DISCORD_WEBHOOK_WIKI_UPDATE",
} as const satisfies Readonly<Record<string, WebhookKey>>;

function deploymentWebhookKey(target: string | null | undefined): WebhookKey | undefined {
  const normalizedTarget = target?.toLowerCase();

  if (!normalizedTarget) {
    return undefined;
  }

  if (
    normalizedTarget === "main" ||
    normalizedTarget === "master" ||
    /^(production|prod)([-_/]|$)/.test(normalizedTarget)
  ) {
    return webhookKeys.production;
  }

  if (/^(staging|stage|dev|develop|development)([-_/]|$)/.test(normalizedTarget)) {
    return webhookKeys.staging;
  }

  return undefined;
}

export const deployWorkflowPath = ".github/workflows/deploy.yml";

export function assertNever(value: never): never {
  throw new TypeError(`Unhandled variant: ${JSON.stringify(value)}`);
}

export function webhookKeyFor(parsedEvent: ParsedGitHubEvent): WebhookKey | undefined {
  switch (parsedEvent.event) {
    case "pull_request":
    case "pull_request_review":
      return webhookKeys.prUpdate;
    case "issue_comment":
      return parsedEvent.payload.issue.pull_request ? webhookKeys.prUpdate : webhookKeys.issueUpdate;
    case "issues":
    case "discussion":
    case "discussion_comment":
      return webhookKeys.issueUpdate;
    case "gollum":
      return webhookKeys.wikiUpdate;
    case "workflow_run": {
      const run = parsedEvent.payload.workflow_run;

      // PR 에서 도는 CI 는 그 PR 알림에 붙여 보여 준다.
      if (run.event === "pull_request") {
        return webhookKeys.prUpdate;
      }

      // deployment 채널에는 머지로 생긴 push 만 남긴다. 다른 워크플로가 끝나 이어
      // 도는 것(workflow_run)이나 예약·수동 실행은 배포와 무관하다.
      if (run.event !== "push") {
        return undefined;
      }

      // Deploy 워크플로는 단계별 결과를 /notify 로 직접 보낸다(embeds/deploy.ts). 일반 알림까지
      // 보내면 같은 배포가 두 번 뜨고, 배포가 꺼져 있을 때는 '건너뜀'만 쌓인다.
      if (run.path === deployWorkflowPath) {
        return undefined;
      }

      return deploymentWebhookKey(run.head_branch);
    }
    case "deployment_status":
      return deploymentWebhookKey(parsedEvent.payload.deployment.environment || parsedEvent.payload.deployment.ref);
    default:
      return assertNever(parsedEvent);
  }
}
