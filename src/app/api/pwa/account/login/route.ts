// 📱 PWA — 🔑 Ega yaratgan login/parol bilan kirish.
//
// Odam ega bergan login+parolni kiritadi:
//   1) Hisob tekshiriladi (user_accounts, parol AES-256-GCM bilan shifrlangan).
//   2) Ega eMaktab hisobini bog'lagan bo'lsa — sessiya ochiladi
//      (odam hech narsa kiritmaydi, faqat 2 ta tugmani ko'radi).
//   3) Bog'lanmagan bo'lsa — "bind" sessiya: odam bir marta eMaktab
//      login/parolini kiritadi va u shifrlab saqlanadi.
import { NextRequest, NextResponse } from "next/server";
import { issueSessionCookie } from "@/lib/pwa";
import { verifyAccount } from "@/lib/user-accounts";
import { openAccountSession } from "@/lib/account-session";

export const dynamic = "force-dynamic";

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

  const opened = await openAccountSession(v.account).catch(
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
  if (opened.kind === "bind") {
    return NextResponse.json({ ok: true, needsBind: true });
  }
  if (opened.kind === "2fa") {
    return NextResponse.json({
      ok: true,
      needs2fa: true,
      botUrl: opened.botUrl,
      message: opened.message,
      account: { id: v.account.id, login: v.account.login },
    });
  }
  if (opened.kind === "captcha") {
    return NextResponse.json({
      ok: true,
      needsCaptcha: true,
      captchaUrl: opened.captchaUrl,
      message: opened.message,
      account: { id: v.account.id, login: v.account.login },
    });
  }
  // invalid | error — hisob kirishga yaroqli, lekin eMaktab hisobi ishlamayapti.
  return NextResponse.json({
    ok: true,
    needsBind: true,
    emaktabProblem: opened.message,
    account: { id: v.account.id, login: v.account.login },
  });
}
