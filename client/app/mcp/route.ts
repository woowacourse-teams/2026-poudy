import { poppyOrigin } from "@/lib/poppy/config";
import { handleMcpJsonRpc } from "@/lib/poppy/mcp/protocol";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 65_536;
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body too large" } },
      { status: 413, headers: NO_STORE },
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: NO_STORE },
    );
  }

  const result = await handleMcpJsonRpc(payload, poppyOrigin(request), request);
  const headers: Record<string, string> = {
    ...NO_STORE,
    ...(result.protocolVersion ? { "MCP-Protocol-Version": result.protocolVersion } : {}),
  };

  if (result.status === 202) return new Response(null, { status: 202, headers });
  return Response.json(result.body, { status: result.status, headers });
}

export function GET(): Response {
  return new Response(null, { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}

export function DELETE(): Response {
  return new Response(null, { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}
