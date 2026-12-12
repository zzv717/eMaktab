// ============================================================================
// 🔑 EGA YARATGAN HISOBLAR — server tomonidagi mantiq (DB + crypto).
//
//   - createAccount()   — login+parol yaratadi (noyob login, shifrlangan parol)
//   - verifyAccount()   — kirishda login+parolni tekshiradi
//   - listAccounts()    — ega paneli uchun ro'yxat (parolsiz!)
//   - rotatePassword()  — parolni yangilash
//   - revokeAccount()   — hisobni bekor qilish (sessiya ham yaroqsiz bo'ladi)
//   - attachEmaktab()   — ega eMaktab login/parolini bog'laydi (tekshirilgan)
//
// Parol hech qachon client'ga qaytmaydi (faqat YARATILGANDA bir marta ko'rsatiladi).
// ============================================================================

import { and, desc, eq, isNull } from "drizzle-orm";
import { randomBytes } from "crypto";
import { db } from "@/db";
import { userAccounts, type UserAccount } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  ACCOUNT_ALPHABET,
  formatAccountPassword,
  isStrongEnoughPassword,
  normalizeAccountLogin,
  normalizeRole,
  suggestAccountLogin,
  type AccountRole,
} from "@/lib/user-accounts-utils";

/** Tasodifiy belgilar (crypto). */
function randomChars(count: number): string {
  const bytes = randomBytes(count);
  let out = "";
  for (let i = 0; i < count; i++) out += ACCOUNT_ALPHABET[bytes[i]! % ACCOUNT_ALPHABET.length];
  return out;
}

/** Yangi login uchun tasodifiy 4 belgi. */
export function randomLoginSuffix(): string {
  return randomChars(4);
}

/** Yangi parol (8 belgi — xxxx-xxxx ko'rinishida). */
export function randomPassword(): string {
  return formatAccountPassword(randomChars(8));
}

export type PublicAccount = {
  id: number;
  login: string;
  fullName: string | null;
  role: AccountRole;
  activationOnly: boolean;
  emaktabLogin: string | null;
  hasEmaktab: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

/** Date → ISO (noto'g'ri/bo'sh qiymatda null — sahifa yiqilmasin). */
function isoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toPublic(row: UserAccount): PublicAccount {
  return {
    id: row.id,
    login: row.login,
    fullName: row.fullName ?? null,
    role: normalizeRole(row.role),
    activationOnly: row.activationOnly !== "no",
    emaktabLogin: row.emaktabLogin ?? null,
    hasEmaktab: Boolean(row.emaktabLogin && row.emaktabPasswordEnc),
    lastLoginAt: isoOrNull(row.lastLoginAt),
    createdAt: isoOrNull(row.createdAt) ?? new Date(0).toISOString(),
  };
}

/**
 * Baza xatosini o'zbekcha, AMALIY xabarga aylantiradi.
 * Eng ko'p uchraydigan sabab: `user_accounts` jadvali hali yaratilmagan
 * (migratsiya qilinmagan) yoki ulanish yo'q.
 */
export function describeAccountDbError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  const low = msg.toLowerCase();
  // Avval USTUN xatosi (jadval bor, lekin eski ko'rinishda) — aniqroq xabar.
  if (low.includes("column") && low.includes("does not exist")) {
    return (
      "`user_accounts` jadvali eski ko'rinishda — ega panelidagi «🔧 Bazani tuzatish» " +
      "tugmasini bosing (yoki /api/admin/migrate-schema?secret=<TELEGRAM_WEBHOOK_SECRET>)"
    );
  }
  if (low.includes("user_accounts") && (low.includes("does not exist") || low.includes("relation"))) {
    return (
      "Bazada `user_accounts` jadvali yo'q — migratsiya qilinmagan. " +
      "Ega panelida «🔧 Bazani tuzatish» tugmasini bosing — jadvallar o'zi yaratiladi."
    );
  }
  if (low.includes("unique") || low.includes("duplicate key")) {
    return "Bu login allaqachon band — boshqa login tanlang";
  }
  if (low.includes("econnrefused") || low.includes("enotfound") || low.includes("connect")) {
    return "Bazaga ulanib bo'lmadi — Vercel'da DATABASE_URL ni tekshiring";
  }
  if (low.includes("encryption_key")) {
    return "ENCRYPTION_KEY serverda sozlanmagan — Vercel → Environment Variables ga qo'shing";
  }
  return msg.slice(0, 200) || "Noma'lum baza xatosi";
}

/** Login bandmi (bekor qilinganlar ham — tarix saqlanadi)? */
async function loginTaken(login: string): Promise<boolean> {
  const rows = await db
    .select({ id: userAccounts.id })
    .from(userAccounts)
    .where(eq(userAccounts.login, login))
    .limit(1);
  return rows.length > 0;
}

export type CreateResult =
  | { ok: true; account: PublicAccount; password: string }
  | { ok: false; error: string };

/**
 * Yangi login+parol yaratadi. Parol FAQAT shu javobda ochiq ko'rinadi —
 * keyin hech qayerdan olinmaydi (zarur bo'lsa parolni yangilash kerak).
 */
export async function createAccount(input: {
  fullName?: string | null;
  role?: string | null;
  activationOnly?: boolean;
  login?: string | null;
  password?: string | null;
}): Promise<CreateResult> {
  const fullName = (input.fullName ?? "").trim().slice(0, 255) || null;
  const role = normalizeRole(input.role);
  const activationOnly = input.activationOnly === false ? "no" : "yes";

  // Login: berilgan bo'lsa normallashtiriladi, aks holda ismdan + tasodifiy qo'shimcha.
  let login = normalizeAccountLogin(input.login);
  if (login) {
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login)) {
      return { ok: false, error: "Login faqat lotin harflari, raqamlar, nuqta va chiziqchadan iborat bo'lsin" };
    }
    if (await loginTaken(login)) return { ok: false, error: "Bu login allaqachon band — boshqasini tanlang" };
  } else {
    for (let i = 0; i < 8 && !login; i++) {
      const candidate = suggestAccountLogin(fullName ?? "user", randomLoginSuffix());
      if (!(await loginTaken(candidate))) login = candidate;
    }
    if (!login) return { ok: false, error: "Login yaratib bo'lmadi — qayta urinib ko'ring" };
  }

  // Parol: berilgan bo'lsa tekshiriladi, aks holda tasodifiy.
  let password = String(input.password ?? "").trim();
  if (password) {
    if (!isStrongEnoughPassword(password)) {
      return { ok: false, error: "Parol kamida 8 belgi, harf va raqamdan iborat bo'lsin" };
    }
  } else {
    password = randomPassword();
  }

  const [row] = await db
    .insert(userAccounts)
    .values({
      login,
      passwordEnc: encryptSecret(password),
      fullName,
      role,
      activationOnly,
    })
    .returning();

  if (!row) return { ok: false, error: "Saqlanmadi — qayta urinib ko'ring" };
  return { ok: true, account: toPublic(row), password };
}

/** Egasi o'zi belgilagan login/parolni bog'lash (eMaktab hisobi). */
export async function attachEmaktabCredentials(
  id: number,
  emaktabLogin: string,
  emaktabPassword: string,
): Promise<boolean> {
  const login = emaktabLogin.trim();
  if (!login || !emaktabPassword) return false;
  const updated = await db
    .update(userAccounts)
    .set({
      emaktabLogin: login,
      emaktabPasswordEnc: encryptSecret(emaktabPassword),
      updatedAt: new Date(),
    })
    .where(eq(userAccounts.id, id))
    .returning({ id: userAccounts.id });
  return updated.length > 0;
}

/**
 * eMaktab login/parolini tekshirib bog'lash — parol allaqachon login bilan
 * tekshirilgan bo'lishi kerak (route'da loginEmaktab orqali).
 */
export async function verifyEmaktabAndAttach(
  id: number,
  emaktabLogin: string,
  emaktabPassword: string,
): Promise<boolean> {
  return attachEmaktabCredentials(id, emaktabLogin, emaktabPassword);
}

/** Yangi parol yaratish (egasi uchun — eski parolni unutgan bo'lsa). */
export async function rotatePassword(id: number): Promise<{ ok: true; password: string } | { ok: false; error: string }> {
  const password = randomPassword();
  const updated = await db
    .update(userAccounts)
    .set({ passwordEnc: encryptSecret(password), updatedAt: new Date() })
    .where(and(eq(userAccounts.id, id), isNull(userAccounts.revokedAt)))
    .returning({ id: userAccounts.id });
  if (updated.length === 0) return { ok: false, error: "Hisob topilmadi" };
  return { ok: true, password };
}

/** Hisobni bekor qilish — login/parol ishlamaydi, sessiya ham yaroqsiz. */
export async function revokeAccount(id: number): Promise<boolean> {
  const updated = await db
    .update(userAccounts)
    .set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(userAccounts.id, id), isNull(userAccounts.revokedAt)))
    .returning({ id: userAccounts.id });
  return updated.length > 0;
}

/** Faol hisoblar ro'yxati (egasi paneli uchun — parolsiz). */
export async function listAccounts(): Promise<PublicAccount[]> {
  const rows = await db
    .select()
    .from(userAccounts)
    .where(isNull(userAccounts.revokedAt))
    .orderBy(desc(userAccounts.createdAt))
    .limit(200);
  return rows.map(toPublic);
}

/** Bitta faol hisob (kirish tekshiruvi uchun). */
export async function activeAccountByLogin(login: string): Promise<UserAccount | null> {
  const key = normalizeAccountLogin(login);
  if (!key) return null;
  const rows = await db
    .select()
    .from(userAccounts)
    .where(and(eq(userAccounts.login, key), isNull(userAccounts.revokedAt)))
    .limit(1);
  return rows[0] ?? null;
}

/** Hisob ID bo'yicha faol yozuv. */
export async function activeAccountById(id: number): Promise<UserAccount | null> {
  const rows = await db
    .select()
    .from(userAccounts)
    .where(and(eq(userAccounts.id, id), isNull(userAccounts.revokedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export type VerifyResult =
  | { ok: true; account: PublicAccount }
  | { ok: false; error: string };

/**
 * Login+parolni tekshiradi. Noto'g'ri bo'lsa — bir xil xabar (login bor-yo'qligini
 * oshkor qilmaydi).
 */
export async function verifyAccount(login: string, password: string): Promise<VerifyResult> {
  const account = await activeAccountByLogin(login);
  const generic = { ok: false as const, error: "Login yoki parol xato" };
  if (!account) return generic;
  let stored = "";
  try {
    stored = decryptSecret(account.passwordEnc);
  } catch {
    return { ok: false, error: "Hisob ma'lumoti buzilgan — egasiga murojaat qiling" };
  }
  if (stored !== password) return generic;

  await db
    .update(userAccounts)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(userAccounts.id, account.id));

  return { ok: true, account: toPublic(account) };
}

/**
 * Faollashtirish ro'yxati uchun egasi bog'lagan eMaktab hisobini olish.
 * (Odam eMaktab loginini o'zi kiritmasa — egasi bog'lagan hisob ishlatiladi.)
 */
export async function linkedEmaktabFor(accountId: number): Promise<{ login: string; password: string } | null> {
  const account = await activeAccountById(accountId);
  if (!account?.emaktabLogin || !account.emaktabPasswordEnc) return null;
  try {
    return { login: account.emaktabLogin, password: decryptSecret(account.emaktabPasswordEnc) };
  } catch {
    return null;
  }
}

/** Hisoblar soni (statistika uchun). */
export async function countAccounts(): Promise<number> {
  const rows = await db
    .select({ id: userAccounts.id })
    .from(userAccounts)
    .where(isNull(userAccounts.revokedAt));
  return rows.length;
}
