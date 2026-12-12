// ============================================================================
// 📋 ODDIY RO'YXAT — ega yaratgan hisob uchun.
//
// Maqsad (egasi talab qilgan sodda oqim):
//   1) Ega BITTA hisob yaratadi (eMaktab hisobini bog'lash SHART EMAS).
//   2) O'sha login/parol bilan /app ga kiriladi → 2 ta bo'lim chiqadi:
//        🎒 O'quvchilar   👪 Ota-onalar
//   3) Har bir bo'limда:
//        ➕ «Yangi login/parol qo'shish»  → login+parol kiritiladi va SAQLANADI
//        ✅ «Hammasini faollashtirish»     → saqlangan login/parollar bilan
//                                            navbatma-navbat eMaktabga kiriladi
//        Natija: «24 tadan 21 tasi kirdi», qolganlari sababi bilan
//        ✏️ Tahrirlash (login yoki parol almashtirish) → tasdiqlangach
//                        YANGI login/parol bilan qayta tekshiriladi
//
// MUHIM: bu yerda eMaktab O'QITUVCHI sessiyasi KERAK EMAS — ro'yxat butunlay
// o'zimizning baza (member_accounts). Har bir login/parol haqiqiy
// login.emaktab.uz orqali tekshiriladi.
// ============================================================================

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { memberAccounts, type MemberAccount } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { loginEmaktab } from "@/lib/emaktab";
import {
  activationSummary,
  type ActivationOutcome,
  type ActivationReason,
  type ActivationSummary,
  type MemberKind,
} from "@/lib/activation-utils";

/** Bitta so'rovда tekshiriladigan login/parol soni (Vercel 60 s limiti). */
export const BATCH_SIZE = 6;
/** Shundan keyin yangi tekshiruv boshlanmaydi — qolganlari keyingi so'rovda. */
const DEADLINE_MS = 42_000;

/** Ro'yxatdagi bitta yozuv (parolsiz — parol hech qachon client'ga chiqmaydi). */
export type ListEntry = {
  id: number;
  kind: MemberKind;
  fullName: string | null;
  login: string | null;
  hasPassword: boolean;
  activatedAt: string | null;
  lastCheckAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
};

function ownerCond(accountId: number) {
  // Ro'yxat kaliti — ega hisobining ID'si (teacherTelegramId = 0, teacherLogin = "@id:N").
  return and(eq(memberAccounts.teacherTelegramId, 0), eq(memberAccounts.teacherLogin, ownerKey(accountId)));
}

function ownerKey(accountId: number): string {
  return `@id:${accountId}`;
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toEntry(row: MemberAccount): ListEntry {
  return {
    id: row.id,
    kind: row.kind === "parent" ? "parent" : "student",
    fullName: row.fullName ?? null,
    login: row.emaktabLogin ?? null,
    hasPassword: Boolean(row.emaktabPasswordEnc),
    activatedAt: iso(row.activatedAt),
    lastCheckAt: iso(row.lastCheckAt),
    lastStatus: row.lastStatus ?? null,
    lastError: row.lastError ?? null,
  };
}

/** Ega hisobining BUTUN ro'yxati (ikkala bo'lim). */
export async function listEntries(
  accountId: number,
): Promise<{ students: ListEntry[]; parents: ListEntry[]; all: ListEntry[] }> {
  const rows = await db
    .select()
    .from(memberAccounts)
    .where(ownerCond(accountId))
    .orderBy(sql`${memberAccounts.createdAt} asc`);
  const all = rows.map(toEntry);
  return {
    students: all.filter((e) => e.kind === "student"),
    parents: all.filter((e) => e.kind === "parent"),
    all,
  };
}

// ---------------------------------------------------------------------------
// ➕ Yangi login/parol qo'shish / ✏️ tahrirlash
// ---------------------------------------------------------------------------

export type SaveResult =
  | {
      ok: true;
      entry: ListEntry;
      role: string;
      roleWarn: string | null;
      /** Tahrirdan keyin yangi login/parol bilan qayta tekshirilgan natija. */
      verified: boolean;
    }
  | { ok: false; error: string; reason: ActivationReason };

export async function saveEntry(input: {
  accountId: number;
  kind: MemberKind;
  id?: number | null;
  fullName?: string | null;
  login: string;
  /** Bo'sh bo'lsa va `id` berilgan bo'lsa — saqlangan parol ishlatiladi. */
  password: string;
}): Promise<SaveResult> {
  const login = input.login.trim();
  let password = input.password;

  // ✏️ Tahrirlashda faqat login almashtirilsa — eski parol qoladi.
  if (!password && input.id) {
    const prev = await db
      .select({ enc: memberAccounts.emaktabPasswordEnc })
      .from(memberAccounts)
      .where(and(eq(memberAccounts.id, input.id), ownerCond(input.accountId)))
      .limit(1);
    const enc = prev[0]?.enc;
    if (enc) {
      try {
        password = decryptSecret(enc);
      } catch {
        return { ok: false, error: "Saqlangan parolni o'qib bo'lmadi — parolni qayta kiriting", reason: "error" };
      }
    }
  }

  if (!login || !password) {
    return { ok: false, error: "Login va parolni kiriting", reason: "no_login" };
  }
  if (login.length > 120 || password.length > 120) {
    return { ok: false, error: "Login yoki parol juda uzun", reason: "error" };
  }

  // 1) HAQIQIY eMaktab orqali tekshirish — login/parol to'g'rimi.
  const res = await loginEmaktab(login, password);
  let reason: ActivationReason = "ok";
  if (res.status !== "ok") {
    if (res.status === "invalid_credentials") {
      return { ok: false, error: "Login yoki parol xato — qaytadan urinib ko'ring", reason: "invalid" };
    }
    if (res.status === "captcha_required") {
      return {
        ok: false,
        error: "eMaktab rasmli kod (captcha) so'radi — 1–2 daqiqadan keyin qayta urinib ko'ring",
        reason: "captcha",
      };
    }
    if (res.status === "error" && res.code === "2fa") {
      // 2FA — parol TO'G'RI, faqat tasdiqlash kerak. Saqlaymiz (keyin tasdiqlanadi).
      reason = "2fa";
    } else {
      return { ok: false, error: res.message || "eMaktabga ulanib bo'lmadi", reason: "error" };
    }
  }

  const actualRole = res.status === "ok" ? res.session.role : "";
  const roleLabelUz: Record<string, string> = {
    student: "o'quvchi",
    parent: "ota-ona",
    teacher: "o'qituvchi",
  };
  const expectedRole = input.kind === "student" ? "student" : "parent";
  const roleWarn =
    res.status === "ok" && actualRole !== expectedRole
      ? `⚠️ Bu hisob eMaktabda «${roleLabelUz[actualRole] ?? actualRole}» rollida — baribir saqlandi.`
      : null;

  const fullName = (
    input.fullName?.trim() ||
    (res.status === "ok" ? res.session.fullName : "") ||
    login
  ).slice(0, 255);

  const values = {
    teacherTelegramId: 0,
    teacherLogin: ownerKey(input.accountId),
    kind: input.kind,
    fullName,
    emaktabLogin: login,
    emaktabPasswordEnc: encryptSecret(password),
    activatedAt: res.status === "ok" ? new Date() : null,
    lastCheckAt: new Date(),
    lastStatus: reason,
    lastError: reason === "ok" ? null : (res as { message?: string }).message?.slice(0, 250) ?? null,
    updatedAt: new Date(),
  };

  // 2) Mavjud yozuvni yangilaymiz yoki yangisini qo'shamiz.
  let row: MemberAccount | undefined;
  if (input.id) {
    // Faqat SHU egaga tegishli yozuvni yangilash.
    const [updated] = await db
      .update(memberAccounts)
      .set(values)
      .where(and(eq(memberAccounts.id, input.id), ownerCond(input.accountId)))
      .returning();
    row = updated;
    if (!row) return { ok: false, error: "Yozuv topilmadi", reason: "error" };
  } else {
    // Aynan shu login allaqachon shu bo'limда bo'lsa — dublikat yaratmaymiz.
    const existing = await db
      .select()
      .from(memberAccounts)
      .where(
        and(
          ownerCond(input.accountId),
          eq(memberAccounts.kind, input.kind),
          sql`lower(${memberAccounts.emaktabLogin}) = ${login.toLowerCase()}`,
        ),
      )
      .limit(1);
    if (existing[0]) {
      const [updated] = await db
        .update(memberAccounts)
        .set(values)
        .where(eq(memberAccounts.id, existing[0].id))
        .returning();
      row = updated;
    } else {
      const [inserted] = await db.insert(memberAccounts).values(values).returning();
      row = inserted;
    }
  }

  if (!row) return { ok: false, error: "Saqlanmadi — qayta urinib ko'ring", reason: "error" };
  return {
    ok: true,
    entry: toEntry(row),
    role: actualRole,
    roleWarn,
    verified: res.status === "ok",
  };
}

/** Yozuvni o'chirish (faqat o'z ro'yxatidan). */
export async function deleteEntry(accountId: number, id: number): Promise<boolean> {
  const rows = await db
    .delete(memberAccounts)
    .where(and(eq(memberAccounts.id, id), ownerCond(accountId)))
    .returning({ id: memberAccounts.id });
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// ✅ Hammasini faollashtirish
// ---------------------------------------------------------------------------

export type RunResult = {
  outcomes: ActivationOutcome[];
  remainingIds: number[];
};

/**
 * Berilgan yozuvlarni navbatma-navbat haqiqiy eMaktabga kiritib chiqadi.
 * Vaqt tugasa — qolganlarini `remainingIds` da qaytaradi (client davom ettiradi).
 */
export async function runEntries(input: {
  accountId: number;
  ids: number[];
  startedAt?: number;
}): Promise<RunResult> {
  const startedAt = input.startedAt ?? Date.now();
  const ids = input.ids.slice(0, BATCH_SIZE);

  const rows = ids.length
    ? await db
        .select()
        .from(memberAccounts)
        .where(and(ownerCond(input.accountId), sql`${memberAccounts.id} = any(${sql.raw(`ARRAY[${ids.join(",")}]`)})`))
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));

  const outcomes: ActivationOutcome[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      outcomes.push({
        memberId: String(id),
        fullName: `#${id}`,
        ok: false,
        reason: "no_login",
        message: "Yozuv topilmadi",
        login: null,
        accountId: id,
      });
      continue;
    }
    const base = {
      memberId: String(row.id),
      fullName: row.fullName ?? row.emaktabLogin ?? `#${row.id}`,
      login: row.emaktabLogin ?? null,
      accountId: row.id,
    };
    if (!row.emaktabLogin || !row.emaktabPasswordEnc) {
      outcomes.push({ ...base, ok: false, reason: "no_login", message: "Login/parol saqlanmagan" });
      continue;
    }
    if (Date.now() - startedAt > DEADLINE_MS) break;

    let reason: ActivationReason = "ok";
    let message = "";
    let botUrl: string | undefined;
    try {
      const password = decryptSecret(row.emaktabPasswordEnc);
      const res = await loginEmaktab(row.emaktabLogin, password);
      if (res.status !== "ok") {
        if (res.status === "invalid_credentials") reason = "invalid";
        else if (res.status === "captcha_required") reason = "captcha";
        else if (res.code === "2fa") {
          reason = "2fa";
          botUrl = res.botUrl;
        } else reason = "error";
        message = res.message || "Kirib bo'lmadi";
      }
    } catch (error) {
      reason = "error";
      message = error instanceof Error ? error.message.slice(0, 120) : "Xatolik";
    }
    outcomes.push({ ...base, ok: reason === "ok", reason, message: message || undefined, ...(botUrl ? { botUrl } : {}) });

    // Natijani yozib qo'yamiz — ro'yxatda status ko'rinadi.
    try {
      await db
        .update(memberAccounts)
        .set({
          lastCheckAt: new Date(),
          lastStatus: reason,
          lastError: reason === "ok" ? null : message.slice(0, 250),
          ...(reason === "ok" ? { activatedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(memberAccounts.id, row.id));
    } catch {
      /* status yozilmasa ham hisobot qaytadi */
    }
  }

  const done = new Set(outcomes.map((o) => Number(o.memberId)));
  return { outcomes, remainingIds: input.ids.filter((id) => !done.has(id)) };
}

/** Bo'lim bo'yicha yakuniy hisobot (client'da ham ishlatiladi). */
export function summaryFor(kind: MemberKind, total: number, outcomes: ActivationOutcome[]): ActivationSummary {
  return activationSummary(kind, total, outcomes);
}

/** Ro'yxatdagi yozuvlar soni (bo'lim bo'yicha). */
export async function countEntries(accountId: number, kind?: MemberKind): Promise<number> {
  const rows = await db
    .select({ id: memberAccounts.id })
    .from(memberAccounts)
    .where(kind ? and(ownerCond(accountId), eq(memberAccounts.kind, kind)) : ownerCond(accountId));
  return rows.length;
}
