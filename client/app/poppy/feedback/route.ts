import { logFeedbackReport, parseFeedbackBody } from "@/lib/poppy/feedback";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseFeedbackBody(request);
  if (!parsed.ok) {
    return Response.json({ error: "invalid_request" }, { status: 400, headers: NO_STORE });
  }

  logFeedbackReport(parsed.report, request);
  return new Response(null, { status: 202, headers: NO_STORE });
}
