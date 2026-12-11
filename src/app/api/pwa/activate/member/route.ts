// 📱 PWA — ✅ Yangi login/parol qo'shish yoki mavjudini tahrirlash.
// Kiritilgan login/parol HAQIQIY eMaktab (login.emaktab.uz) orqali tekshiriladi:
//   - to'g'ri bo'lsa → shifrlab saqlanadi ("muvaffaqiyatli qo'shildi")
//   - xato bo'lsa   → "Login yoki parol xato"
// Parol javobda hech qachon qaytarilmaydi.
import { NextRequest, NextResponse } from "next/server";
import { readSession, withEmaktabSession } from "@/lib/pwa";
import { deleteSavedAccount, invalidateActivationCaches, saveMemberCredentials } from "@/lib/pwa-activation";
import type { MemberKind } from "@/lib/activation-utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = {
  action?: "save" | "delete";
  kind?: string;
  classId?: string;
  memberId?: string;
  accountId?: number;
  fullName?: string;
  login?: string;
  password?: string;
  id?: number;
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

  // O'chirish — login/parolni ro'yxatdan olib tashlash.
  if (body.action === "delete") {
    if (!body.id) return NextResponse.json({ ok: false, error: "Yozuv topilmadi" }, { status: 400 });
    const deleted = await deleteSavedAccount(session.login, body.id);
    invalidateActivationCaches();
    return NextResponse.json(
      deleted ? { ok: true, deleted: true } : { ok: false, error: "Yozuv topilmadi" },
      { status: deleted ? 200 : 404 },
    );
  }

  const login = (body.login ?? "").trim().toLowerCase();
  const password = body.password ?? "";
  if (!login || !password) {
    return NextResponse.json({ ok: false, error: "Login va parolni kiriting" }, { status: 400 });
  }
  // eMaktab loginlari odatda qisqa; juda uzun qiymatlar — xato kiritish.
  if (login.length > 120 || password.length > 120) {
    return NextResponse.json({ ok: false, error: "Login yoki parol juda uzun" }, { status: 400 });
  }

  const r = await withEmaktabSession(session.login, async (s) => {
    if (s.role !== "teacher") return { denied: true as const };
    return saveMemberCredentials({
      session: s,
      teacherLogin: session.login,
      kind,
      classId: body.classId ?? "",
      memberId: body.memberId ?? null,
      accountId: body.accountId ?? null,
      fullName: (body.fullName ?? "").slice(0, 255),
      login,
      password,
    });
  });

  if (!r.ok) return NextResponse.json({ ok: false, error: r.error, auth: r.auth }, { status: r.auth ? 401 : 502 });
  if ("denied" in r.data) {
    return NextResponse.json({ ok: false, error: "Faollashtirish faqat o'qituvchilar uchun" }, { status: 403 });
  }
  if (!r.data.ok) {
    return NextResponse.json({ ok: false, error: r.data.error, reason: r.data.reason }, { status: 400 });
  }

  invalidateActivationCaches();
  return NextResponse.json({
    ok: true,
    message: "✅ Muvaffaqiyatli qo'shildi — login va parol tekshirildi va shifrlab saqlandi",
    account: r.data.account,
    role: r.data.role,
    roleWarn: r.data.roleWarn,
  });
}
