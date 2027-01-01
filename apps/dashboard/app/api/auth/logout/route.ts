import { NextResponse } from "next/server";
import { logOut } from "../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await logOut();
  return NextResponse.redirect(new URL("/login", request.url), 303);
}
