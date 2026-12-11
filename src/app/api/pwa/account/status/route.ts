// 📱 PWA — 🔄 "Tasdiqlash" holatini tekshirish (2FA kutish oynasi uchun).
//
// Ikki holat qo'llab-quvvatlanadi:
//   A) Ega hisobi (session.accountId bor) — eMaktab login/paroli hisobda saqlangan,
//      shu orqali qayta tekshiriladi.
//   B) Oddiy (eski) yo'l: odam eMaktab login/parolini to'g'ridan-to'g'ri kiritgan,
//      2FA so'ralgan. Login/parol `pwa_accounts`da shifrlangan holda yotadi —
//      shu orqali qayta tekshiriladi (qayta kiritish shart emas).
//
// Natijalar:
//   ok        → tasdiqlangan, sessiya ochildi (kira oladi)
//   pending   → hali kutilmoqda (2FA o'tmagan)
//   captcha   → rasmli kod kerak
//   invalid   → eMaktab logini/paroli o'zgangan
// Brauzer bu route'ni 8 soniyada bir marta chaqiradi (faqat oyna ochiq bo'lganda).
import { NextRequest, NextResponse } from "next/server";
import { issueSessionCookie, readSession, getAccount, type PwaProfile } from "@/lib/pwa";
import { activeAccountById } from "@/lib/user-accounts";
import { openAccountSession } from "@/lib/account-session";
import { decryptSecret } from "@/lib/crypto";
import { loginEmaktab } from "@/lib/emaktab";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "Avval kiring" }, { status: 401 });

  // ---------- A) Ega hisobi orqali kirgan ----------
  if (session.accountId) {
    const account = await activeAccountById(session.accountId);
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

  // ---------- B) Oddiy yo'l (ega hisobisiz) — login pwa_accounts'da ----------
  const login = (session.login ?? "").trim();
  if (!login) return NextResponse.json({ ok: true, state: "unknown" });

  const acc = await getAccount(login).catch(() => null);
  if (!acc?.passwordEnc) {
    // Login/parol saqlanmagan — qayta kiritish kerak.
    return NextResponse.json({ ok: true, state: "invalid", message: "Login/parol saqlanmagan — qayta kiring." });
  }

  let password = "";
  try {
    password = decryptSecret(acc.passwordEnc);
  } catch {
    return NextResponse.json({ ok: true, state: "invalid", message: "Saqlangan ma'lumot buzilgan — qayta kiring." });
  }

  const res = await loginEmaktab(login, password).catch(() => null);
  if (!res) return NextResponse.json({ ok: true, state: "error", message: "eMaktabga ulanib bo'lmadi" });

  if (res.status === "ok") {
    const profile: PwaProfile = {
      login,
      name: res.session.fullName || session.name || login,
      role: res.session.role,
      school: res.session.active.schoolName ?? "-",
      group: res.session.active.groupName ?? "-",
      scope: "full",
    };
    const out = NextResponse.json({ ok: true, state: "ok", profile });
    issueSessionCookie(out, profile);
    return out;
  }
  if (res.status === "error" && res.code === "2fa") {
    return NextResponse.json({ ok: true, state: "pending", botUrl: res.botUrl, message: res.message });
  }
  if (res.status === "captcha_required") {
    return NextResponse.json({ ok: true, state: "captcha", captchaUrl: res.captchaUrl, message: res.message });
  }
  if (res.status === "invalid_credentials") {
    return NextResponse.json({ ok: true, state: "invalid", message: "Login yoki parol o'zgargan — qayta kiring." });
  }
  return NextResponse.json({ ok: true, state: "error", message: res.message });
}
