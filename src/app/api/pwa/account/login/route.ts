// 📱 PWA — 🔑 Ega yaratgan login/parol bilan kirish.
//
// Odam ega bergan login+parolni kiritadi:
//   1) Hisob tekshiriladi (user_accounts, parol AES-256-GCM bilan shifrlangan).
//   2) Ega eMaktab hisobini bog'lagan bo'lsa — sessiya ochiladi
//      (odam hech narsa kiritmaydi, faqat 2 ta tugmani ko'radi).
//   3) Bog'lanmagan bo'lsa — «bog'lash» ekrani KO'RSATILMAYDI (egasi talabi):
//      login/parol to'g'ri bo'lsa odam darhol ichkariga kiradi va 2 bo'limli
//      ro'yxat oqimini ko'radi; parol xato bo'lsa «Login yoki parol xato».
//      eMaktabga ulash faqat o'quvchi/ota-ona login-parolini qo'shganda kerak.
import { NextRequest, NextResponse } from "next/server";
import { issueSessionCookie, type PwaProfile } from "@/lib/pwa";
import { verifyAccount } from "@/lib/user-accounts";
import { openAccountSessionWithPassword } from "@/lib/account-session";

export const dynamic = "force-dynamic";

/**
 * Tasdiqlash (2FA) yoki captcha kutilayotgan payt uchun vaqtinchalik sessiya.
 * Bu cookie FAQAT /api/pwa/account/status'ga "kim kutyapti" ni aytadi —
 * ma'lumot panellariga ruxsat bermaydi (scope: "confirm").
 * 2FA oynasi 8 soniyada bir marta holatni shu sessiya orqali tekshiradi va
 * tasdiqlangach darhol to'liq sessiyaga o'tadi.
 */
function bindProfile(account: {
  id: number;
  login: string;
  fullName: string | null;
  role: string;
  activationOnly: boolean;
}): PwaProfile {
  return {
    login: account.login,
    name: account.fullName || account.login,
    role: account.role,
    school: "-",
    group: "-",
    accountId: account.id,
    accountLogin: account.login,
    activationOnly: account.activationOnly,
    // scope: "bind" = ma'lumot panellari yopiq, faqat 2FA/captcha holatini
    // tekshirish uchun vaqtinchalik sessiya (bind EKRANI endi yo'q).
    scope: "bind",
  };
}

export async function POST(req: NextRequest) {
  let body: { login?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Noto'g'ri so'rov" }, { status: 400 });
  }
  const login = (body.login ?? "").trim();
  const password = (body.password ?? "").trim();
  if (!login || !password) {
    return NextResponse.json({ ok: false, error: "Login va parolni kiriting" }, { status: 400 });
  }

  const v = await verifyAccount(login, password).catch(() => null);
  if (!v || !v.ok) {
    return NextResponse.json(
      { ok: false, error: v && !v.ok ? v.error : "Login yoki parol xato" },
      { status: 401 },
    );
  }

  const opened = await openAccountSessionWithPassword(v.account, password).catch(
    (error: unknown) =>
      ({
        kind: "error",
        message: error instanceof Error ? error.message.slice(0, 140) : "Sessiya ochilmadi",
      }) as const,
  );
  if (opened.kind === "ok") {
    const res = NextResponse.json({ ok: true, profile: opened.profile, bound: true });
    issueSessionCookie(res, opened.profile);
    return res;
  }
  if (opened.kind === "2fa") {
    const res = NextResponse.json({
      ok: true,
      needs2fa: true,
      botUrl: opened.botUrl,
      message: opened.message,
      account: { id: v.account.id, login: v.account.login },
    });
    // Muhim: sessiya berilmasa status route 401 beradi va oyna o'zi yopilmaydi.
    issueSessionCookie(res, bindProfile(v.account));
    return res;
  }
  if (opened.kind === "captcha") {
    const res = NextResponse.json({
      ok: true,
      needsCaptcha: true,
      captchaUrl: opened.captchaUrl,
      message: opened.message,
      account: { id: v.account.id, login: v.account.login },
    });
    issueSessionCookie(res, bindProfile(v.account));
    return res;
  }
  // invalid | error | none — kirish amalga oshmadi, aniq sabab qaytaramiz.
  return NextResponse.json(
    {
      ok: false,
      error: "message" in opened ? opened.message : "Login yoki parol xato",
    },
    { status: 401 },
  );
}
