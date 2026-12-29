import { buildPoppyDocument, poppyOrigin } from "@/lib/poppy/config";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const document = buildPoppyDocument(poppyOrigin(request));
  return Response.json(document, {
    headers: {
      "Cache-Control": "public, max-age=300",
    },
  });
}
