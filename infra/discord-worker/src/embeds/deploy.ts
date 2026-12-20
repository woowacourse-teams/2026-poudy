import type { DeployResult, DeployStageResult } from "../notify.ts";
import { type DiscordEmbed, embedColors, truncateText } from "./shared.ts";

// Deploy 워크플로의 순서와 같다. 앞 단계가 실패하면 뒤 단계는 건너뛴다.
const stageOrder = [
  ["backendImage", "백엔드 이미지"],
  ["backendDeploy", "백엔드 배포"],
  ["frontendImage", "프론트 이미지"],
  ["frontendDeploy", "프론트 배포"],
] as const satisfies readonly (readonly [keyof DeployResult["stages"], string])[];

const marks: Readonly<Record<DeployStageResult, string>> = {
  success: "✅",
  failure: "❌",
  cancelled: "⏹️",
  skipped: "⏭️",
};

const environmentNames = { production: "운영", staging: "스테이징" } as const;

// 실패한 단계에 따라 호스트에 무엇이 떠 있는지 알려 준다. deploy/compose/deploy.sh 는
// 새 컨테이너가 healthy 가 되지 않으면 그 역할만 이전 태그로 되돌린다.
const hostStateByStage: Readonly<Record<(typeof stageOrder)[number][0], string>> = {
  backendImage: "이미지를 만들지 못해 서버는 바뀌지 않았습니다.",
  backendDeploy: "백엔드는 이전 버전으로 되돌렸고, 프론트는 배포하지 않았습니다.",
  frontendImage: "백엔드는 새 버전으로 떠 있고, 프론트는 이전 버전 그대로입니다.",
  frontendDeploy: "백엔드는 새 버전으로 떠 있고, 프론트는 이전 버전으로 되돌렸습니다.",
};

export function deployResultEmbed(report: DeployResult): DiscordEmbed {
  const stopped = stageOrder.find(([key]) => report.stages[key] === "failure" || report.stages[key] === "cancelled");
  const succeeded = stageOrder.every(([key]) => report.stages[key] === "success");
  const environment = environmentNames[report.channel];
  const title = succeeded
    ? `✅ [${environment}] 배포 완료`
    : stopped
      ? `❌ [${environment}] 배포 실패 · ${stopped[1]}`
      : `⚠️ [${environment}] 배포가 끝까지 돌지 않았습니다`;
  const lines: string[] = [];

  if (report.commitTitle) {
    lines.push(`**${truncateText(report.commitTitle, 180)}**`);
  }

  lines.push(stageOrder.map(([key, name]) => `${marks[report.stages[key]]} ${name}`).join("\n"));

  if (stopped) {
    lines.push(hostStateByStage[stopped[0]]);
  }

  lines.push(`[실행 기록 보기](${report.runUrl})`);

  return {
    title,
    url: report.runUrl,
    color: succeeded ? embedColors.green : embedColors.red,
    author: { name: "GitHub Actions · Deploy", url: report.runUrl, icon_url: undefined },
    description: truncateText(lines.join("\n\n"), 4096),
    fields: [
      { name: "커밋", value: `\`${report.sha.slice(0, 7)}\``, inline: true },
      { name: "백엔드 태그", value: `\`${report.backendTag}\``, inline: true },
      { name: "프론트 태그", value: `\`${report.frontendTag}\``, inline: true },
      ...(report.runAttempt && report.runAttempt > 1
        ? [{ name: "재시도", value: `${report.runAttempt}회차`, inline: true }]
        : []),
    ],
    footer: { text: report.repository ?? "Poudy 배포" },
    timestamp: report.timestamp ?? new Date().toISOString(),
  };
}
