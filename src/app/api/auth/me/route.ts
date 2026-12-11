import { NextResponse } from "next/server";
import { readSessionToken, tokenFromCookieHeader } from "@/lib/session";
import { loadDb } from "@/server/db";

export async function GET(request: Request) {
  const session = await readSessionToken(tokenFromCookieHeader(request.headers.get("cookie") ?? ""));
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const db = loadDb();
  const account = db.users.find((user) => user.id === session.userId);
  const institution = db.institutions.find((item) => item.id === account?.institutionId);
  return NextResponse.json({
    userId: session.userId,
    role: session.role,
    name: session.name,
    username: session.username,
    provider: session.provider,
    institutionId: session.role === "super_admin" ? null : (account?.institutionId ?? null),
    institutionName: session.role === "super_admin" ? "All schools" : (institution?.name ?? "School"),
    dismissed: account?.dismissed ?? [],
  });
}
