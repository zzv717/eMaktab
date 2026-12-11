// 📱 PWA — 🔗 Ega hisobiga eMaktab login/parolini bog'lash (bir marta).
//
// Odam ega bergan login bilan kiradi, keyin bir marta eMaktab login/parolini
// kiritadi. Parol HAQIQIY eMaktabda tekshiriladi va shifrlab saqlanadi
// (user_accounts.emaktab_password_enc). Keyingi kirishlarda odam uni boshqa
// kiritmaydi — ilova o'zi eMaktabga kiradi.
//
// 2FA holati: eMaktab hisobni tasdiqlashni so'rasa — tasdiqlash oynasi
// (rasmiy @emaktab_auth_bot havolasi) qaytadi; tasdiqlangach shu route qayta
// chaqiriladi (sessiya "bind" bo'lib qolgani uchun qayta kirish oson).
import { NextRequest, NextResponse } from "next/server";
import { readSession, saveAccount, issueSessionCookie } from "@/lib/pwa";
import { activeAccountById, attachEmaktabCredentials, verifyEmaktabAndAttach } from "@/lib/user-accounts";
import { loginEmaktab } from "@/lib/emaktab";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "Avval kiring" }, { status: 401 });
  if (!session.accountId) {
    return NextResponse.json({ ok: false, error: "Bu sessiya ega hisobiga bog'lanmagan" }, { status: 400 });
  }

  let body: { login?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Noto'g'ri so'rov" }, { status: 400 });
  }
  const login = (body.login ?? "").trim();
  const password = body.password ?? "";
  if (!login || !password) {
    return NextResponse.json({ ok: false, error: "eMaktab login va parolini kiriting" }, { status: 400 });
  }
  if (login.length > 120 || password.length > 120) {
    return NextResponse.json({ ok: false, error: "Login yoki parol juda uzun" }, { status: 400 });
  }

  const account = await activeAccountById(session.accountId);
  if (!account) return NextResponse.json({ ok: false, error: "Hisob topilmadi" }, { status: 404 });

  const res = await loginEmaktab(login, password);

  if (res.status === "invalid_credentials") {
    return NextResponse.json(
      { ok: false, error: "Login yoki parol xato — qaytadan urinib ko'ring" },
      { status: 400 },
    );
  }
  if (res.status === "captcha_required") {
    return NextResponse.json(
      {
        ok: false,
        needsCaptcha: true,
        captchaUrl: res.captchaUrl,
        error: "eMaktab rasmli kod (captcha) so'radi — 1–2 daqiqadan keyin qayta urinib ko'ring",
      },
      { status: 400 },
    );
  }
  if (res.status === "error" && res.code === "2fa") {
    // Login/parol TO'G'RI, lekin eMaktab hisobni tasdiqlashni so'rayapti.
    // Parolni saqlaymiz — tasdiqlangach qayta urinishda ishlatiladi.
    await attachEmaktabCredentials(account.id, login, password).catch(() => false);
    return NextResponse.json(
      {
        ok: false,
        needs2fa: true,
        botUrl: res.botUrl ?? "https://t.me/emaktab_auth_bot",
        error: res.message,
      },
      { status: 409 },
    );
  }
  if (res.status !== "ok") {
    return NextResponse.json({ ok: false, error: res.message || "eMaktabga ulanib bo'lmadi" }, { status: 502 });
  }

  // ✅ Muvaffaqiyat — eMaktab hisobini ega hisobiga bog'laymiz.
  const attached = await verifyEmaktabAndAttach(account.id, login, password);
  if (!attached) return NextResponse.json({ ok: false, error: "Saqlab bo'lmadi" }, { status: 500 });

  // Sessiya endi to'liq: eMaktab ma'lumotlari mavjud.
  const profile = {
    login,
    name: account.fullName || res.session.fullName || login,
    role: res.session.role,
    school: res.session.active.schoolName ?? "-",
    group: res.session.active.groupName ?? "-",
    accountId: account.id,
    accountLogin: account.login,
    activationOnly: account.activationOnly !== "no",
    scope: "full" as const,
  };
  await saveAccount(login, password, profile, res.session.cookies).catch(() => null);
  const out = NextResponse.json({ ok: true, profile });
  issueSessionCookie(out, profile);
  return out;
}
