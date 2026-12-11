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
