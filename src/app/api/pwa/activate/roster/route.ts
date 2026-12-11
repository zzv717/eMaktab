// 📱 PWA — ✅ Faollashtirish: sinf ro'yxati + saqlangan loginlar (parolsiz)
import { NextRequest, NextResponse } from "next/server";
import { readSession, withEmaktabSession } from "@/lib/pwa";
import { buildRoster, teacherClasses } from "@/lib/pwa-activation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "Avval kiring" }, { status: 401 });
  const classId = req.nextUrl.searchParams.get("classId") ?? "";

  const r = await withEmaktabSession(session.login, async (s) => {
    if (s.role !== "teacher") return { denied: true as const };
    const classes = await teacherClasses(s);
    if (classes.length === 0) {
      return { classes, roster: null };
    }
    const roster = await buildRoster(s, session.login, classId);
    return { classes, roster };
  });

  if (!r.ok) return NextResponse.json({ ok: false, error: r.error, auth: r.auth }, { status: r.auth ? 401 : 502 });
  if ("denied" in r.data) {
    return NextResponse.json({ ok: false, error: "Faollashtirish faqat o'qituvchilar uchun" }, { status: 403 });
  }
  return NextResponse.json({ ok: true, ...r.data });
}
