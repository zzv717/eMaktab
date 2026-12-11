// 📱 PWA — joriy sessiya (profil + passkey holati + ega hisobi).
import { NextRequest, NextResponse } from "next/server";
import { credentialsForLogin, readSession } from "@/lib/pwa";
import { activeAccountById } from "@/lib/user-accounts";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, authed: false });
  }
  // Ega hisobi bekor qilingan bo'lsa — sessiya ham darhol yaroqsiz.
  if (session.accountId) {
    const acc = await activeAccountById(session.accountId).catch(() => null);
    if (!acc) {
      return NextResponse.json({ ok: false, authed: false, revoked: true });
    }
  }
  const creds = session.scope === "bind" ? [] : await credentialsForLogin(session.login).catch(() => []);
  return NextResponse.json({
    ok: true,
    authed: true,
    profile: session,
    hasPasskey: creds.length > 0,
  });
}
