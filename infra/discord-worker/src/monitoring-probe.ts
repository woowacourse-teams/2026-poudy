import { sendDiscordEmbed } from "./discord.ts";
import { type DiscordEmbed, embedColors } from "./embeds/shared.ts";
import type { WorkerEnv } from "./routing.ts";
import { deleteOpsState, readOpsState, writeOpsState } from "./worker-state.ts";

// 서비스 경보는 모두 모니터링 서버의 Grafana 가 보낸다. 그 서버가 죽으면 경보도 함께
// 멈추므로, AWS 밖에서 도는 이 Worker 가 Grafana 를 직접 확인한다.
export const monitoringHealthUrl = "https://monitoring.poudy.site/api/health";

// 재시작이나 짧은 네트워크 끊김으로 알리지 않도록, 이만큼 계속 실패해야 알린다.
const downAlertAfterMs = 10 * 60_000;
const probeTimeoutMs = 10_000;
const stateKey = "ops:monitoring-down";

type DownState = { readonly since: number; readonly alerted: boolean };

async function isMonitoringHealthy(): Promise<boolean> {
  try {
    const response = await fetch(monitoringHealthUrl, { signal: AbortSignal.timeout(probeTimeoutMs) });

    if (!response.ok) {
      return false;
    }

    const body: unknown = await response.json();

    return typeof body === "object" && body !== null && "database" in body && body.database === "ok";
  } catch {
    return false;
  }
}

function minutesSince(since: number, now: number): number {
  return Math.round((now - since) / 60_000);
}

function monitoringEmbed(down: boolean, since: number, now: number): DiscordEmbed {
  const url = "https://monitoring.poudy.site/";

  return {
    title: down ? "🚨 모니터링 서버 응답 없음" : "✅ 모니터링 서버 회복",
    url,
    color: down ? embedColors.red : embedColors.green,
    author: { name: "Discord Worker · 외부 확인", url, icon_url: undefined },
    description: down
      ? `Grafana가 ${minutesSince(since, now)}분째 응답하지 않습니다. 이 동안에는 서비스 장애 알림도 오지 않습니다. 모니터링 서버와 Cloudflare 터널을 확인하세요.`
      : `Grafana가 다시 응답합니다. 약 ${minutesSince(since, now)}분 동안 응답이 없었습니다.`,
    fields: [],
    footer: { text: "5분마다 확인" },
    timestamp: new Date(now).toISOString(),
  };
}

// 상태가 바뀔 때만 Durable Object SQLite 에 쓴다.
export async function probeMonitoring(env: WorkerEnv, now: number = Date.now()): Promise<void> {
  const storage = env.WORKER_STATE;
  const webhookUrl = env.DISCORD_WEBHOOK_PRODUCTION;

  if (!storage || !webhookUrl) {
    return;
  }

  const healthy = await isMonitoringHealthy();
  const stored = await readOpsState(storage, stateKey);
  const state: DownState | undefined = stored ? JSON.parse(stored) : undefined;

  if (healthy) {
    if (!state) {
      return;
    }

    // 알리지 않은 짧은 끊김이면 기록만 지운다.
    if (state.alerted) {
      const result = await sendDiscordEmbed(webhookUrl, monitoringEmbed(false, state.since, now));

      // 회복 알림을 못 보냈으면 다음 확인 때 다시 보낸다.
      if (result.kind !== "delivered") {
        return;
      }
    }

    await deleteOpsState(storage, stateKey);
    return;
  }

  if (!state) {
    await writeOpsState(storage, stateKey, JSON.stringify({ since: now, alerted: false } satisfies DownState));
    return;
  }

  if (state.alerted || now - state.since < downAlertAfterMs) {
    return;
  }

  const result = await sendDiscordEmbed(webhookUrl, monitoringEmbed(true, state.since, now));

  if (result.kind === "delivered") {
    await writeOpsState(storage, stateKey, JSON.stringify({ since: state.since, alerted: true } satisfies DownState));
  }
}
