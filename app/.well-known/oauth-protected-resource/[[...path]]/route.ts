import { NextResponse } from "next/server";
import { CORS, originOf, protectedResource } from "@/lib/mcp/metadata";

// Atende /.well-known/oauth-protected-resource e a variante com o caminho do recurso (/api/mcp).
export function GET(req: Request) {
  return NextResponse.json(protectedResource(originOf(req)), { headers: CORS });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
