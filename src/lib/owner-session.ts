// ============================================================================
// 🔐 EGA (OWNER) SESSIYASI — brauzerdagi ega paneli uchun.
//
// Ega: maxfiy tizim login + parol + tasdiqlash kodi (2FA) kiritadi
// (bot_users.sysAdmin bilan BIR XIL maxfiy qiymatlar — src/lib/system-admin.ts).
// Muvaffaqiyatli bo'lsa qisqa muddatli `owner_sid` cookie yoziladi.
//
// ⚠️ Maxfiy qiymatlar kod ichida YO'Q — faqat SHA-256 hashlar (system-admin.ts).
// ============================================================================

import { NextRequest, NextResponse } from "next/server";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { checkSecret, sysSecretsConfigured } from "@/lib/system-admin";

export const OWNER_COOKIE = "owner_sid";
const OWNER_TTL_MS = 12 * 60 * 60 * 1000; // 12 soat

function cookieOpts(maxAge: number) {
  return { httpOnly: true as const, sameSite: "lax" as const, secure: true, path: "/", maxAge };
}

/** Ega cookie'sini yozish. */
export function issueOwnerCookie(res: NextResponse, ownerName: string): void {
  const payload = encryptSecret(JSON.stringify({ owner: ownerName, exp: Date.now() + OWNER_TTL_MS }));
  res.cookies.set(OWNER_COOKIE, payload, cookieOpts(OWNER_TTL_MS / 1000));
}

export function clearOwnerCookie(res: NextResponse): void {
  res.cookies.set(OWNER_COOKIE, "", { ...cookieOpts(0), maxAge: 0 });
}

/** Cookie'dan ega sessiyasini o'qish. */
export function readOwner(req: NextRequest | Request): { owner: string } | null {
  try {
    const raw = (req as NextRequest).cookies?.get(OWNER_COOKIE)?.value;
    if (!raw) return null;
    // Moslik: eski (ikki marta kodlangan) cookie'lar ham o'qiladi.
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      decoded = raw;
    }
    const data = JSON.parse(decryptSecret(decoded)) as { owner: string; exp: number };
    if (!data.exp || data.exp < Date.now()) return null;
    return { owner: data.owner };
  } catch {
    return null;
  }
}

/**
 * Diagnostika — qaysi qiymat mos kelmaganini aniqlash uchun.
 * ⚠️ HAQIQIY QIYMATLARNI HECH QACHON QAYTARMAYDI — faqat "sozlanganmi" va uzunlik.
 * Bu egasiga "qayerda xato" ekanini aytadi: login mi, parol mi, 2FA mi.
 */
export type OwnerDiag = {
  /** Qaysi maydonlar mos keldi. */
  loginOk: boolean;
  passOk: boolean;
  codeOk: boolean;
  /** ENV'da uzunliklar (0 = sozlanmagan). */
  envLengths: { login: number; pass: number; code: number };
  /** Kiritilgan qiymatlar uzunligi (bo'shliqlar trim qilingan). */
  givenLengths: { login: number; pass: number; code: number };
  /** Ehtimoliy sabab — o'zbekcha maslahat. */
  hints: string[];
};

export function diagnoseOwnerInput(input: { login?: string; password?: string; code?: string }): OwnerDiag {
  const envLogin = (process.env.SYS_LOGIN ?? "").trim();
  const envPass = (process.env.SYS_PASS ?? "").trim();
  const envCode = (process.env.SYS_2FA ?? "").trim();
  const login = String(input.login ?? "").trim();
  const password = String(input.password ?? "").trim();
  const code = String(input.code ?? "").trim();

  const d: OwnerDiag = {
    loginOk: checkSecret("login", login),
    passOk: checkSecret("pass", password),
    codeOk: checkSecret("2fa", code),
    envLengths: { login: envLogin.length, pass: envPass.length, code: envCode.length },
    givenLengths: { login: login.length, pass: password.length, code: code.length },
    hints: [],
  };

  if (d.loginOk && d.passOk && d.codeOk) return d;

  // 1) Uzunlik mos kelmasa — qiymat boshqacha
  if (!d.loginOk && envLogin.length > 0 && login.length > 0) {
    if (login.length !== envLogin.length) {
      d.hints.push(
        `Login uzunligi mos emas: serverda ${envLogin.length} belgi, sizda ${login.length} belgi. ` +
          "Login to'liq nusxalanganini tekshiring (bo'shliq, qo'shimcha harf).",
      );
    } else {
      d.hints.push(
        "Login uzunligi to'g'ri, lekin belgilar boshqacha — katta/kichik harf yoki " +
          "o'xshash belgilar (O↔0, l↔I, 1↔l) chalkashgan bo'lishi mumkin.",
      );
    }
  }
  if (!d.passOk && envPass.length > 0 && password.length > 0) {
    if (password.length !== envPass.length) {
      d.hints.push(
        `Parol uzunligi mos emas: serverda ${envPass.length} belgi, sizda ${password.length} belgi. ` +
          "Parol to'liq nusxalanmagan bo'lishi mumkin.",
      );
    } else {
      d.hints.push("Parol uzunligi to'g'ri, lekin belgilar boshqacha.");
    }
  }
  if (!d.codeOk && envCode.length > 0 && code.length > 0) {
    d.hints.push(
      `Tasdiqlash kodi mos emas (serverda ${envCode.length} belgi, sizda ${code.length} belgi).`,
    );
  }

  // 2) ENV'da qiymat bo'sh
  if (envLogin.length === 0) d.hints.push("SYS_LOGIN serverda BO'SH — Vercel'da qiymat kiritilmagan.");
  if (envPass.length === 0) d.hints.push("SYS_PASS serverda BO'SH — Vercel'da qiymat kiritilmagan.");
  if (envCode.length === 0) d.hints.push("SYS_2FA serverda BO'SH — Vercel'da qiymat kiritilmagan.");

  // 3) Env qiymati bo'shliq bilan boshlanadi/tugaydi (trim qilinadi → uzunlik kamaygan)
  const rawLen = (process.env.SYS_LOGIN ?? "").length;
  const rawPassLen = (process.env.SYS_PASS ?? "").length;
  const rawCodeLen = (process.env.SYS_2FA ?? "").length;
  if (rawLen !== envLogin.length || rawPassLen !== envPass.length || rawCodeLen !== envCode.length) {
    d.hints.push(
      "ENV qiymatlarida bo'shliq (probel/yangi qator) bor — server ularni olib tashlaydi, " +
        "shuning uchun uzunlik biroz farq qilishi mumkin. Kiritganingizda bo'shliqsiz yozing.",
    );
  }

  return d;
}

/**
 * Uchala maxfiy qiymatni tekshirish (login → parol → 2FA).
 * Qiymatlar ENV'dan olinadi (SYS_LOGIN / SYS_PASS / SYS_2FA) — kodda hash YO'Q.
 */
export function checkOwnerSecrets(input: { login?: string; password?: string; code?: string }): {
  ok: boolean;
  error?: string;
} {
  const configured = sysSecretsConfigured();
  if (!configured.ok) {
    return {
      ok: false,
      error:
        "Ega kirishi serverda sozlanmagan. Vercel → Settings → Environment Variables ga " +
        "SYS_LOGIN, SYS_PASS, SYS_2FA qo'shing, so'ng redeploy qiling.",
    };
  }
  const login = (input.login ?? "").trim();
  const password = (input.password ?? "").trim();
  const code = (input.code ?? "").trim();
  if (!login || !password) return { ok: false, error: "Login va parolni kiriting" };
  if (!checkSecret("login", login)) return { ok: false, error: "Login yoki parol xato" };
  if (!checkSecret("pass", password)) return { ok: false, error: "Login yoki parol xato" };
  if (!code) return { ok: false, error: "Tasdiqlash kodini kiriting" };
  if (!checkSecret("2fa", code)) return { ok: false, error: "Tasdiqlash kodi xato" };
  return { ok: true };
}
