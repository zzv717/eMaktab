// 📱 PWA — 🔄 "Tasdiqlash" holatini tekshirish (2FA kutish oynasi uchun).
//
// Odam rasmiy @emaktab_auth_bot orqali telefon raqamini tasdiqlagach, bu route
// ega hisobiga bog'langan eMaktab login/parolini qayta tekshiradi:
//   - 2FA o'tgan bo'lsa  → sessiya ochiladi ("ok") va kira oladi;
//   - hali kutilayotgan bo'lsa → "pending";
//   - eMaktab login/paroli noto'g'ri bo'lsa → "invalid" (ega yangilashi kerak).
//
// Brauzer bu route'ni 5–8 soniyada bir marta chaqiradi (faqat tasdiqlash
// oynasi ochiq bo'lganda), shuning uchun yuklama kichik.
import { NextRequest, NextResponse } from "next/server";
import { issueSessionCookie, readSession } from "@/lib/pwa";
import { activeAccountById } from "@/lib/user-accounts";
import { openAccountSession } from "@/lib/account-session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "Avval kiring" }, { status: 401 });

  // Sessiyasiz (yangi kirishda) — hisobni parametr orqali ham olish mumkin emas
  // (xavfsizlik): faqat joriy sessiya hisobiga ishlaydi.
  let accountId = session.accountId;
  if (!accountId) {
    // Eski sessiya (ega hisobisiz) — eMaktab session login bo'yicha tekshiriladi.
    return NextResponse.json({ ok: true, state: "unknown" });
  }

  const account = await activeAccountById(accountId);
  if (!account) return NextResponse.json({ ok: false, error: "Hisob faol emas" }, { status: 403 });

  const opened = await openAccountSession({
    id: account.id,
    login: account.login,
    fullName: account.fullName,
    role: account.role as "teacher" | "student" | "parent",
    activationOnly: account.activationOnly !== "no",
    emaktabLogin: account.emaktabLogin ?? null,
    hasEmaktab: Boolean(account.emaktabLogin && account.emaktabPasswordEnc),
    lastLoginAt: account.lastLoginAt ? new Date(account.lastLoginAt).toISOString() : null,
    createdAt: new Date(account.createdAt).toISOString(),
  }).catch((error: unknown) => ({
    kind: "error" as const,
    message: error instanceof Error ? error.message.slice(0, 140) : "Tekshirib bo'lmadi",
  }));

  if (opened.kind === "ok") {
    const res = NextResponse.json({ ok: true, state: "ok", profile: opened.profile });
    issueSessionCookie(res, opened.profile);
    return res;
  }
  if (opened.kind === "2fa") {
    return NextResponse.json({ ok: true, state: "pending", botUrl: opened.botUrl, message: opened.message });
  }
  if (opened.kind === "captcha") {
    return NextResponse.json({ ok: true, state: "captcha", captchaUrl: opened.captchaUrl, message: opened.message });
  }
  if (opened.kind === "invalid") {
    return NextResponse.json({ ok: true, state: "invalid", message: opened.message });
  }
  if (opened.kind === "bind") {
    return NextResponse.json({ ok: true, state: "bind" });
  }
  return NextResponse.json({ ok: true, state: "error", message: opened.message });
}
