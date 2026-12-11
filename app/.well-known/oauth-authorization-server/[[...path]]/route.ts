import { NextResponse } from "next/server";
import { CORS, authorizationServer, originOf } from "@/lib/mcp/metadata";

export function GET(req: Request) {
  return NextResponse.json(authorizationServer(originOf(req)), { headers: CORS });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
