// 📱 PWA — ✅ Barchasini faollashtirish: saqlangan login/parollar bilan
// haqiqiy eMaktabga navbatma-navbat kirib chiqadi.
//
// Vercel'da bitta so'rov 60 soniya bilan cheklangan — shuning uchun ish bo'laklarga
// bo'linadi: client har safar tekshirilmagan a'zolarni yuboradi, server bir nechtasini
// tekshirib, qolganlarini `remaining` da qaytaradi. Hisobot oxirida yig'iladi.
import { NextRequest, NextResponse } from "next/server";
import { readSession, withEmaktabSession } from "@/lib/pwa";
import { autoAttachFromPage, invalidateActivationCaches, runActivationBatch, type RunTarget } from "@/lib/pwa-activation";
import type { MemberKind } from "@/lib/activation-utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = {
  action?: "run" | "auto-attach";
  kind?: string;
  classId?: string;
  targets?: Array<{ memberId?: string; fullName?: string; accountId?: number | null }>;
};

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "Avval kiring" }, { status: 401 });

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const kind: MemberKind = body.kind === "parent" ? "parent" : "student";
  const classId = body.classId ?? "";

  const r = await withEmaktabSession(session.login, async (s) => {
    if (s.role !== "teacher") return { denied: true as const };

    // eMaktab sahifasidagi ochiq login/parollarni sinab, avtomatik biriktirish.
    if (body.action === "auto-attach") {
      const res = await autoAttachFromPage({
        session: s,
        teacherLogin: session.login,
        kind,
        classId,
      });
      return { autoAttached: res.outcomes };
    }

    const targets: RunTarget[] = (body.targets ?? [])
      .map((t) => ({
        memberId: String(t.memberId ?? ""),
        fullName: String(t.fullName ?? t.memberId ?? ""),
        accountId: typeof t.accountId === "number" ? t.accountId : null,
      }))
      .filter((t) => t.memberId);
    if (targets.length === 0) {
      return { outcomes: [], remaining: [] as RunTarget[] };
    }
    // Deadline har bir so'rov uchun alohida (serverless 60 s limiti) — client
    // qolganlarni keyingi so'rovda davom ettiradi.
    const res = await runActivationBatch({ teacherLogin: session.login, kind, targets });
    return res;
  });

  if (!r.ok) return NextResponse.json({ ok: false, error: r.error, auth: r.auth }, { status: r.auth ? 401 : 502 });
  if ("denied" in r.data) {
    return NextResponse.json({ ok: false, error: "Faollashtirish faqat o'qituvchilar uchun" }, { status: 403 });
  }
  if ("autoAttached" in r.data) invalidateActivationCaches();
  return NextResponse.json({ ok: true, ...r.data });
}
