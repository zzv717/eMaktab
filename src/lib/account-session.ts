// ============================================================================
// 🔑 Ega yaratgan hisob uchun sessiya ochish (login route + qayta tekshirish).
//
// Tartib:
//   1) eMaktab hisobi bog'lanmagan bo'lsa → "bind" (odam bir marta kiritadi).
//   2) Saqlangan sessiya (cookie) ishlasa → DARHOL ochiladi (captcha/2FA yo'q).
//   3) Aks holda haqiqiy login qilinadi:
//        ok         → sessiya ochiladi
//        2fa        → tasdiqlash oynasi (rasmiy bot havolasi bilan)
//        captcha    → rasmli kod so'raladi
//        invalid    → eMaktab logini/paroli eskirgan
// ============================================================================

import { loginEmaktab, type EmaktabLoginStatus } from "@/lib/emaktab";
import { saveAccount, storedSessionFor, type PwaProfile } from "@/lib/pwa";
import { decryptSecret } from "@/lib/crypto";
import { activeAccountByLogin, type PublicAccount } from "@/lib/user-accounts";

export type OpenSessionResult =
  | { kind: "ok"; profile: PwaProfile }
  | { kind: "bind" }
  | { kind: "2fa"; botUrl: string; message: string }
  | { kind: "captcha"; captchaUrl?: string; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "error"; message: string };

function fullProfile(
  account: PublicAccount,
  emaktabLogin: string,
  session: { fullName?: string; role: string; active: { schoolName?: string; groupName?: string } },
): PwaProfile {
  return {
    login: emaktabLogin,
    name: account.fullName || session.fullName || emaktabLogin,
    role: session.role,
    school: session.active.schoolName ?? "-",
    group: session.active.groupName ?? "-",
    accountId: account.id,
    accountLogin: account.login,
    activationOnly: account.activationOnly,
    scope: "full",
  };
}

/**
 * Ega hisobi uchun sessiyani ochishga harakat qiladi.
 * Muvaffaqiyatli bo'lsa — profil qaytadi (cookie'lar `saveAccount` da saqlangan).
 */
export async function openAccountSession(account: PublicAccount): Promise<OpenSessionResult> {
  const row = await activeAccountByLogin(account.login);
  if (!row?.emaktabLogin || !row.emaktabPasswordEnc) return { kind: "bind" };

  let emailLogin = row.emaktabLogin;
  let emailPassword = "";
  try {
    emailPassword = decryptSecret(row.emaktabPasswordEnc);
  } catch {
    return { kind: "error", message: "eMaktab hisobi ma'lumoti buzilgan — egasiga murojaat qiling" };
  }
  emailLogin = emailLogin.trim();

  // 1) Saqlangan cookie'lar bilan (login qilmaslik — 2FA/captcha kamroq chiqadi).
  const stored = await storedSessionFor(emailLogin, emailPassword).catch(() => null);
  if (stored) {
    const profile = fullProfile(account, emailLogin, stored);
    await saveAccount(emailLogin, emailPassword, profile, stored.cookies).catch(() => null);
    return { kind: "ok", profile };
  }

  // 2) Haqiqiy login.
  const res: EmaktabLoginStatus = await loginEmaktab(emailLogin, emailPassword);
  if (res.status === "ok") {
    const profile = fullProfile(account, emailLogin, res.session);
    await saveAccount(emailLogin, emailPassword, profile, res.session.cookies).catch(() => null);
    return { kind: "ok", profile };
  }
  if (res.status === "captcha_required") {
    return {
      kind: "captcha",
      captchaUrl: res.captchaUrl,
      message: res.message || "eMaktab rasmli kod (captcha) so'ramoqda",
    };
  }
  if (res.status === "invalid_credentials") {
    return {
      kind: "invalid",
      message:
        "eMaktab logini yoki paroli o'zgargan ko'rinadi. Egasi (ega) hisobni yangilashi yoki " +
        "siz eMaktab login/parolingizni qayta kiritishingiz kerak.",
    };
  }
  if (res.code === "2fa") {
    return {
      kind: "2fa",
      botUrl: res.botUrl ?? "https://t.me/emaktab_auth_bot",
      message: res.message,
    };
  }
  return { kind: "error", message: res.message || "eMaktabga ulanib bo'lmadi" };
}
