import { z } from "zod";

import { capturePoppyEvent } from "./telemetry";

const MAX_BODY_BYTES = 16_384;
const MAX_TASK_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2_000;

const FeedbackReportSchema = z.object({
  task: z.string().trim().min(1).max(MAX_TASK_LENGTH),
  description: z.string().trim().min(1).max(MAX_DESCRIPTION_LENGTH),
});

export type FeedbackReport = z.infer<typeof FeedbackReportSchema>;

type ParseResult =
  { readonly ok: true; readonly report: FeedbackReport } | { readonly ok: false; readonly reason: string };

export const parseFeedbackBody = async (request: Request): Promise<ParseResult> => {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return { ok: false, reason: "body_too_large" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  const result = FeedbackReportSchema.safeParse(parsed);
  if (!result.success) return { ok: false, reason: "schema_mismatch" };
  return { ok: true, report: result.data };
};

export const logFeedbackReport = (report: FeedbackReport, request: Request): void => {
  const hasSessionHeader = Boolean(request.headers.get("poppy-session"));
  const poppyVersion = request.headers.get("poppy-version") ?? null;

  // Poppy §10.2: Session JWTs and tokens are secrets and MUST NEVER be logged.
  console.info(
    JSON.stringify({
      kind: "poppy_feedback",
      untrustedData: true,
      hasSessionHeader,
      poppyVersion,
      task: report.task,
      description: report.description,
    }),
  );

  capturePoppyEvent("poppy_feedback_received", {
    source: "poppy_feedback",
    has_session_header: hasSessionHeader,
    poppy_version: poppyVersion,
    task: report.task,
    description: report.description,
  });
};
