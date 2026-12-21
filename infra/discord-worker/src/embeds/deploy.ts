import type { DeployResult } from "../notify.ts";
import { type DiscordEmbed, embedColors } from "./shared.ts";

const environmentNames = { production: "운영", staging: "스테이징" } as const;

export function deployResultEmbed(report: DeployResult): DiscordEmbed {
  const environment = environmentNames[report.channel];
  const succeeded = report.outcome === "success";

  return {
    title: succeeded ? `✅ ${environment} 배포 완료` : `❌ ${environment} 배포 실패`,
    url: report.runUrl,
    color: succeeded ? embedColors.green : embedColors.red,
    author: { name: "GitHub Actions · Deploy", url: report.runUrl, icon_url: undefined },
    description: `[실행 기록 보기](${report.runUrl})`,
    fields: [],
    footer: { text: report.repository ?? "Poudy 배포" },
    timestamp: report.timestamp ?? new Date().toISOString(),
  };
}
