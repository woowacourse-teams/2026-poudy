import { poppyOrigin } from "@/lib/poppy/config";
import { renderPoudySkillMarkdown } from "@/lib/poppy/skill";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const markdown = renderPoudySkillMarkdown(poppyOrigin(request).origin);
  return new Response(markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
