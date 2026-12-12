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

import { loginEmaktab, resumeAfterConfirm, type EmaktabLoginStatus } from "@/lib/emaktab";
import { saveAccount, storedSessionFor, type PwaProfile } from "@/lib/pwa";
import { decryptSecret } from "@/lib/crypto";
import { activeAccountByLogin, attachEmaktabCredentials, type PublicAccount } from "@/lib/user-accounts";

export type OpenSessionResult =
  | { kind: "ok"; profile: PwaProfile }
  | { kind: "bind" }
  | { kind: "none" }
  | {
      kind: "2fa";
      botUrl: string;
      message: string;
      /**
       * eMaktab 2FA sahifasidagi cookie'lar. Bot tasdiqlagach AYNAN shu jar
       * bilan sessiya ochiladi → qayta tasdiqlash so'ralmaydi.
       */
      confirmCookies?: Record<string, string>;
    }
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

// ---------------------------------------------------------------------------
// 🔐 2FA tasdiqlash holatini saqlash / qayta ishlatish
// ---------------------------------------------------------------------------

/**
 * 2FA jar'ini vaqtincha saqlash (`pwa_accounts.session_enc`).
 * Bot tasdiqlagach shu jar bilan sessiya tiklanadi — yangi login qilinmaydi
 * (aks holda eMaktab yana 2FA so'raydi).
 */
async function saveConfirmCookies(emaktabLogin: string, cookies?: Record<string, string>): Promise<void> {
  if (!cookies || Object.keys(cookies).length === 0) return;
  const { db } = await import("@/db");
  const { pwaAccounts } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { encryptSecret } = await import("@/lib/crypto");
  await db
    .update(pwaAccounts)
    .set({ sessionEnc: encryptSecret(JSON.stringify(cookies)) })
    .where(eq(pwaAccounts.emaktabLogin, emaktabLogin.toLowerCase()));
}

/**
 * 2FA tasdiqlanganini tekshirib, sessiyani tiklash.
 *
 * Ishlatilishi: `/api/pwa/account/status` — oyna har 8 soniyada chaqiradi.
 * Jar saqlangan bo'lsa, `resumeAfterConfirm` orqali eMaktabga qayta kiramiz.
 * Bot tasdiqlagan bo'lsa eMaktab DARHOL kiradi (2FA sahifasi qaytmaydi) —
 * "qayta tasdiqlash so'ramasin" talabi shu yerda bajariladi.
 */
export async function resumeAfterBotConfirm(
  emaktabLogin: string,
  emaktabPassword: string,
): Promise<OpenSessionResult> {
  const { db } = await import("@/db");
  const { pwaAccounts } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { decryptSecret } = await import("@/lib/crypto");

  const rows = await db
    .select({ sessionEnc: pwaAccounts.sessionEnc })
    .from(pwaAccounts)
    .where(eq(pwaAccounts.emaktabLogin, emaktabLogin.toLowerCase()))
    .limit(1);
  const enc = rows[0]?.sessionEnc;
  // Jar umuman yo'q → qo'ng'iroq qiluvchi oddiy login oqimiga o'tsin.
  if (!enc) return { kind: "none" };

  let cookies: Record<string, string>;
  try {
    cookies = JSON.parse(decryptSecret(enc)) as Record<string, string>;
  } catch {
    return { kind: "2fa", botUrl: "https://t.me/emaktab_auth_bot", message: "Tasdiqlash sessiyasi buzilgan" };
  }

  const res = await resumeAfterConfirm(cookies, emaktabLogin);
  if (res.status !== "ok") {
    if (res.status === "error" && res.code === "2fa") {
      return {
        kind: "2fa",
        botUrl: res.botUrl ?? "https://t.me/emaktab_auth_bot",
        message: res.message,
        confirmCookies: res.cookies,
      };
    }
    return { kind: "error", message: res.message };
  }

  // Tasdiqlandi! Sessiya cookie'larini saqlaymiz — keyingi safar 2FA chiqmaydi.
  await saveAccount(emaktabLogin, emaktabPassword, {
    login: emaktabLogin,
    name: res.session.fullName || emaktabLogin,
    role: res.session.role,
    school: res.session.active.schoolName ?? "-",
    group: res.session.active.groupName ?? "-",
    scope: "full",
  }, res.session.cookies).catch(() => null);

  return {
    kind: "ok",
    profile: {
      login: emaktabLogin,
      name: res.session.fullName || emaktabLogin,
      role: res.session.role,
      school: res.session.active.schoolName ?? "-",
      group: res.session.active.groupName ?? "-",
      scope: "full",
    },
  };
}


/**
 * Ega hisobi bilan kirish — "bog'lash" ekranini chetlab o'tib.
 *
 * Muammo: ega hisob yaratganda eMaktab login/parolini bog'lamagan bo'lsa,
 * odam har safar "eMaktab hisobini bog'lash" ekraniga urilardi va orqaga
 * qaytib, 2 tugmali menyuga o'ta olmasdi.
 *
 * Yechim: odam kiritgan login+parolni eMaktabda ham sinab ko'ramiz
 * (ega odatda login sifatida eMaktab loginini tanlaydi, parol ham bir xil
 * bo'ladi). Natija:
 *   ok      → hisob avtomatik bog'lanadi va sessiya ochiladi (menyu ochiladi)
 *   2FA     → parol TO'G'RI (eMaktab 2FA'ni faqat to'g'ri paroldan keyin so'raydi)
 *             → hisob bog'lanadi, jar saqlanadi, tasdiqlash oynasi ochiladi
 *   captcha → rasmli kod
 *   boshqa  → "bind" (parol eMaktabga to'g'ri kelmadi — bir marta so'raymiz)
 */
export async function openAccountSessionWithPassword(
  account: PublicAccount,
  appPassword: string,
): Promise<OpenSessionResult> {
  // 🎯 Faollashtirish hisobi (o'quvchi/ota-ona ro'yxatini yuritadigan):
  // eMaktab hisobini bog'lash SHART EMAS va 2FA ham kerak emas — bu hisob
  // ega bergan login/parol bilan ishlaydi, ro'yxat butunlay o'zimizning.
  // ⚠️ account.activationOnly — PublicAccount'da boolean (true = faollashtirish rejimi).
  // Lekin xom UserAccount'dan kelganda satr bo'lishi mumkin ("yes"/"no") —
  // shuning uchun aniq boolean'ga keltiramiz.
  const isActivationAccount =
    account.activationOnly === true ||
    (account.activationOnly as unknown) === "yes" ||
    (account.activationOnly as unknown) === "1";

  if (isActivationAccount) {
    return {
      kind: "ok",
      profile: {
        login: account.login,
        name: account.fullName || account.login,
        role: account.role,
        school: "—",
        group: "—",
        accountId: account.id,
        accountLogin: account.login,
        activationOnly: true,
        scope: "full",
      },
    };
  }

  const row = await activeAccountByLogin(account.login);

  // Allaqachon bog'langan — odatdagi yo'l.
  if (row?.emaktabLogin && row.emaktabPasswordEnc) {
    return openAccountSession(account);
  }

  // Bog'lanmagan: ega bergan login+parolni eMaktabda sinab ko'ramiz.
  const attempt = await loginEmaktab(account.login, appPassword).catch(() => null);

  if (attempt?.status === "ok") {
    await attachEmaktabCredentials(account.id, account.login, appPassword).catch(() => false);
    const profile = fullProfile(account, account.login, attempt.session);
    await saveAccount(account.login, appPassword, profile, attempt.session.cookies).catch(() => null);
    return { kind: "ok", profile };
  }

  if (attempt?.status === "error" && attempt.code === "2fa") {
    // Parol to'g'ri (2FA faqat to'g'ri paroldan keyin chiqadi) — bog'laymiz.
    await attachEmaktabCredentials(account.id, account.login, appPassword).catch(() => false);
    await saveConfirmCookies(account.login, attempt.cookies);
    // Sessiya qayta ishlatilishi uchun pwa_accounts'ga ham yozamiz.
    await saveAccount(
      account.login,
      appPassword,
      {
        login: account.login,
        name: account.fullName || account.login,
        role: account.role,
        school: "-",
        group: "-",
        accountId: account.id,
        accountLogin: account.login,
        activationOnly: account.activationOnly,
        scope: "bind",
      },
      attempt.cookies,
    ).catch(() => null);
    return {
      kind: "2fa",
      botUrl: attempt.botUrl ?? "https://t.me/emaktab_auth_bot",
      message: attempt.message,
      confirmCookies: attempt.cookies,
    };
  }

  if (attempt?.status === "captcha_required") {
    return {
      kind: "captcha",
      captchaUrl: attempt.captchaUrl,
      message: attempt.message || "eMaktab rasmli kod (captcha) so'ramoqda",
    };
  }

  // Parol eMaktabga to'g'ri kelmadi → bir marta bog'lashni so'raymiz.
  return { kind: "bind" };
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
    // 2FA jar'i SAQLANADI: bot tasdiqlagach shu jar bilan sessiya tiklanadi.
    await saveConfirmCookies(row.emaktabLogin, res.cookies).catch(() => null);
    return {
      kind: "2fa",
      botUrl: res.botUrl ?? "https://t.me/emaktab_auth_bot",
      message: res.message,
      confirmCookies: res.cookies,
    };
  }
  return { kind: "error", message: res.message || "eMaktabga ulanib bo'lmadi" };
}
