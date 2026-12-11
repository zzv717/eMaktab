// ---------------------------------------------------------------------------
// 🔐 TIZIM BOSHQARUVI — ega (owner) kirishi: login + parol + tasdiqlash kodi.
//
// ⚠️ BU HAQDA FOYDALANUVCHILARGA HECH QACHON YOZILMAYDI:
// yoriqnoma, registratsiya, xabarlar — hech joyda tilga olinmaydi.
// Bot faqat "Parolni yuboring" / "Tasdiqlash kodini yuboring" deydi.
//
// Qiymatlar ENV'da saqlanadi (kodda EMAS):
//   SYS_LOGIN      — maxfiy login
//   SYS_PASS       — maxfiy parol
//   SYS_2FA        — tasdiqlash kodi (2FA)
//
// Xavfsizlik uchun:
//   • qiymatlar hech qayerga log'ga yozilmaydi;
//   • solishtirish doimiy vaqtli (timingSafeEqual) — taxmin qilish qiyin;
//   • ENV bo'sh bo'lsa kirish UMUMAN ishlamaydi (fail-closed) — "bo'sh parol"
//     bilan kirib bo'lmaydi;
//   • hashSecret() saqlanib qoldi (testlar va moslik uchun).
// ---------------------------------------------------------------------------

import { createHash, timingSafeEqual } from "crypto";
import { db } from "@/db";
import { botUsers, type BotUser } from "@/db/schema";
import { eq } from "drizzle-orm";

export type SysSecretName = "login" | "pass" | "2fa";
export type SysSecretDomain = SysSecretName;

const ENV_BY_DOMAIN: Record<SysSecretName, string> = {
  login: "SYS_LOGIN",
  pass: "SYS_PASS",
  "2fa": "SYS_2FA",
};

// sha256("<domain>:emaktab-sys:<qiymat>") — hash (env qiymatidan ham, testlarda ham)
export function hashSecret(domain: SysSecretDomain, value: string): string {
  return createHash("sha256").update(`${domain}:emaktab-sys:${value}`).digest("hex");
}

/** ENV'dagi maxfiy qiymat (yo'q bo'lsa null). */
function secretFromEnv(name: SysSecretName): string | null {
  const value = process.env[ENV_BY_DOMAIN[name]];
  return value && value.trim() ? value.trim() : null;
}

/** ENV sozlanganmi (ega kirishi ishlaydimi?). */
export function sysSecretsConfigured(): { ok: boolean; missing: SysSecretName[] } {
  const missing = (Object.keys(ENV_BY_DOMAIN) as SysSecretName[]).filter((n) => !secretFromEnv(n));
  return { ok: missing.length === 0, missing };
}

/**
 * Kiritilgan qiymat ENV'dagi maxfiy qiymatga mos keladimi.
 * ENV bo'sh bo'lsa — HAR DOIM false (fail-closed: bo'sh parol bilan kirish yo'q).
 */
export function checkSecret(name: SysSecretName, input: string | null | undefined): boolean {
  const expected = secretFromEnv(name);
  if (!expected) return false;
  // Kiritilgan qiymat ham trim qilinadi (foydalanuvchi nusxa ko'chirganda bo'shliq qo'shilib qolishi mumkin).
  const given = String(input ?? "").trim();
  if (!given) return false;
  // Doimiy vaqtli solishtirish (uzunliklar farq qilsa — hash ustida, ya'ni baribir).
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Tizim sessiyasi bormi (bot_users.sys_admin ustuni — o'quvchi ma'lumotlariga tegmaydi). */
export function isSystemAdmin(user: Pick<BotUser, "sysAdmin">): boolean {
  return user.sysAdmin === "yes";
}

export async function grantSystemAdmin(tgId: number): Promise<void> {
  await db
    .update(botUsers)
    .set({ sysAdmin: "yes", updatedAt: new Date() })
    .where(eq(botUsers.telegramId, tgId));
}

export async function revokeSystemAdmin(tgId: number): Promise<void> {
  await db
    .update(botUsers)
    .set({ sysAdmin: "no", updatedAt: new Date() })
    .where(eq(botUsers.telegramId, tgId));
}
