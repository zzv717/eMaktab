// ============================================================================
// ✅ Faollashtirish (PWA) — sinf a'zolarining eMaktab login/parolini saqlash va
// "barchasini faollashtirish" (haqiqiy eMaktabga navbatma-navbat kirib chiqish).
//
// - Login/parol HAR DOIM shifrlanadi (AES-256-GCM, ENCRYPTION_KEY).
// - Parol hech qachon client'ga qaytmaydi (faqat "parol bor" belgisi).
// - Har bir "tekshirish" haqiqiy login.emaktab.uz orqali bo'ladi.
// - Vercel'da 60 soniya limiti bor — shuning uchun ishlov BO'LAKLARGA bo'linadi:
//   client qolgan a'zolarni yuboradi, server imkon qadarini tekshirib qaytaradi.
// ============================================================================

import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { botUsers, memberAccounts, type MemberAccount } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  fetchClassMembers,
  fetchTeacherClasses,
  fetchTeacherGroups,
  loginEmaktab,
  type ClassInfo,
  type EmaktabSession,
  type TeacherGroup,
} from "@/lib/emaktab";
import {
  matchAccountsToMembers,
  type ActivateClass,
  type ActivateMember,
  type ActivateSaved,
  type ActivationOutcome,
  type ActivationReason,
  type MemberKind,
} from "@/lib/activation-utils";

/** Bitta so'rovda tekshiriladigan a'zolar soni (serverless limitiga xavfsiz sig'adi). */
export const ACTIVATION_BATCH = 6;
/** 50 soniyadan keyin yangi tekshiruv boshlanmaydi (Vercel'da 60 s limit). */
const ACTIVATION_DEADLINE_MS = 45_000;

// ---------------------------------------------------------------------------
// Yozuv egasi: saqlangan loginlar `member_accounts` da ikki xil yoziladi:
//  - bot orqali: teacherTelegramId = o'qituvchining Telegram ID'si
//  - PWA orqali: teacherTelegramId = 0, teacherLogin = eMaktab logini (kichik harf)
// Shuning uchun ikkalasi bo'yicha ham qidiramiz (0 hech qachon moslashtirilmaydi!).
// ---------------------------------------------------------------------------

async function telegramIdFor(loginKey: string): Promise<number> {
  const rows = await db
    .select({ telegramId: botUsers.telegramId })
    .from(botUsers)
    .where(sql`lower(${botUsers.emaktabLogin}) = ${loginKey}`)
    .limit(1);
  return rows[0]?.telegramId ?? 0;
}

function ownerCond(loginKey: string, telegramId: number): SQL {
  const byLogin = sql`lower(${memberAccounts.teacherLogin}) = ${loginKey}`;
  return telegramId > 0 ? or(byLogin, eq(memberAccounts.teacherTelegramId, telegramId))! : byLogin;
}

// ---------------------------------------------------------------------------
// Sinf ro'yxati (o'qituvchi sinflari) — qisqa kesh
// ---------------------------------------------------------------------------

const groupsCache = new Map<string, { groups: ActivateClass[]; exp: number }>();
const GROUPS_TTL = 10 * 60 * 1000;

export async function teacherClasses(session: EmaktabSession): Promise<ActivateClass[]> {
  const key = `${session.userId}:${session.cookies["UZDnevnikAuth_a"] ?? ""}`;
  const cached = groupsCache.get(key);
  if (cached && cached.exp > Date.now()) return cached.groups;

  let raw: TeacherGroup[] = await fetchTeacherGroups(session).catch(() => []);
  if (raw.length === 0) {
    const list = await fetchTeacherClasses(session).catch(() => []);
    const cts = new Set(session.classTeacherGroupIds ?? []);
    raw = list.map((c) => ({
      classId: c.classId,
      className: c.className,
      isClassTeacher: cts.has(c.classId),
      subjects: [] as string[],
    }));
  }
  // Sinf rahbari sinflari birinchi turadi.
  const groups: ActivateClass[] = raw
    .map((g) => ({ classId: g.classId, className: g.className, isClassTeacher: g.isClassTeacher === true }))
    .sort((a, b) => Number(b.isClassTeacher) - Number(a.isClassTeacher) || a.className.localeCompare(b.className));
  groupsCache.set(key, { groups, exp: Date.now() + GROUPS_TTL });
  return groups;
}

// ---------------------------------------------------------------------------
// Sinf a'zolari (ro'yxat) — qisqa kesh (eMaktab sahifasini ortiqcha yuklamaslik uchun)
// ---------------------------------------------------------------------------

const classInfoCache = new Map<string, { info: ClassInfo; exp: number }>();
const CLASS_INFO_TTL = 10 * 60 * 1000;

export async function classMembers(
  session: EmaktabSession,
  classId: string,
  className: string,
): Promise<ClassInfo> {
  const key = `${session.userId}|${classId}`;
  const cached = classInfoCache.get(key);
  if (cached && cached.exp > Date.now()) return cached.info;
  const info = await fetchClassMembers(session, classId, className);
  classInfoCache.set(key, { info, exp: Date.now() + CLASS_INFO_TTL });
  return info;
}

/** "Yangi login/parol qo'shildi" / "Barchasini tekshir" dan keyin ro'yxat yangilansin. */
export function invalidateActivationCaches(): void {
  classInfoCache.clear();
}

// ---------------------------------------------------------------------------
// Saqlangan a'zolar
// ---------------------------------------------------------------------------

async function savedAccountsFor(login: string, kind: MemberKind): Promise<MemberAccount[]> {
  const loginKey = login.toLowerCase();
  const tg = await telegramIdFor(loginKey);
  return db
    .select()
    .from(memberAccounts)
    .where(and(eq(memberAccounts.kind, kind), ownerCond(loginKey, tg)));
}

async function findSavedRow(input: {
  loginKey: string;
  tg: number;
  kind: MemberKind;
  accountId: number | null;
  memberId: string | null;
  emaktabLogin: string;
}): Promise<MemberAccount | null> {
  const owner = ownerCond(input.loginKey, input.tg);

  if (input.accountId) {
    const rows = await db
      .select()
      .from(memberAccounts)
      .where(and(eq(memberAccounts.id, input.accountId), eq(memberAccounts.kind, input.kind), owner))
      .limit(1);
    if (rows[0]) return rows[0];
  }
  if (input.memberId) {
    const rows = await db
      .select()
      .from(memberAccounts)
      .where(and(eq(memberAccounts.kind, input.kind), eq(memberAccounts.memberId, input.memberId), owner))
      .limit(1);
    if (rows[0]) return rows[0];
  }
  // Aynan shu login avval saqlangan bo'lsa — yangilaymiz (dublikat yozuv qolmasin).
  const rows = await db
    .select()
    .from(memberAccounts)
    .where(
      and(
        eq(memberAccounts.kind, input.kind),
        sql`lower(${memberAccounts.emaktabLogin}) = ${input.emaktabLogin}`,
        owner,
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

function toSaved(acc: MemberAccount): ActivateSaved {
  return {
    id: acc.id,
    memberId: acc.memberId ?? null,
    fullName: acc.fullName ?? null,
    login: acc.emaktabLogin ?? null,
    hasPassword: Boolean(acc.emaktabPasswordEnc),
    activatedAt: acc.activatedAt ? new Date(acc.activatedAt).toISOString() : null,
  };
}

type Pair = { member: { memberId: string; fullName: string }; account: MemberAccount | null };

function toMember(m: { memberId: string; fullName: string }, acc: MemberAccount | null): ActivateMember {
  return {
    memberId: m.memberId,
    fullName: m.fullName,
    accountId: acc?.id ?? null,
    // Parol hech qachon yuborilmaydi: faqat login + "parol bor" belgisi.
    login: acc?.emaktabLogin ?? null,
    hasPassword: Boolean(acc?.emaktabPasswordEnc),
    activatedAt: acc?.activatedAt ? new Date(acc.activatedAt).toISOString() : null,
  };
}

export type ClassRoster = {
  classId: string;
  className: string;
  isClassTeacher: boolean;
  students: ActivateMember[];
  parents: ActivateMember[];
  /** Ro'yxatga bog'lanmagan saqlangan loginlar (eski/boshqa sinf) — tahrirlash uchun. */
  unmatchedStudents: ActivateSaved[];
  unmatchedParents: ActivateSaved[];
  /** eMaktab sahifasida ochiq ko'ringan login/parollar soni (avto biriktirish uchun). */
  credentialCount: number;
};

/** Tanlangan sinf ro'yxati + saqlangan loginlar (parolsiz). */
export async function buildRoster(
  session: EmaktabSession,
  login: string,
  classId: string,
): Promise<ClassRoster> {
  const classes = await teacherClasses(session);
  const cl = classes.find((c) => c.classId === classId) ?? classes[0];
  if (!cl) throw new Error("Sizga biriktirilgan sinf topilmadi");
  const info = await classMembers(session, cl.classId, cl.className);

  const [studentAccs, parentAccs] = await Promise.all([
    savedAccountsFor(login, "student"),
    savedAccountsFor(login, "parent"),
  ]);

  const s = matchAccountsToMembers<{ memberId: string; fullName: string }, MemberAccount>(info.students, studentAccs);
  const p = matchAccountsToMembers<{ memberId: string; fullName: string }, MemberAccount>(info.parents, parentAccs);

  return {
    classId: info.classId,
    className: info.className,
    isClassTeacher: cl.isClassTeacher,
    students: s.pairs.map(({ member, account }) => toMember(member, account)),
    parents: p.pairs.map(({ member, account }) => toMember(member, account)),
    unmatchedStudents: s.unmatched.map(toSaved),
    unmatchedParents: p.unmatched.map(toSaved),
    credentialCount: info.credentials.length,
  };
}

// ---------------------------------------------------------------------------
// Login/parolni tekshirib saqlash ("Yangi login/parol qo'shish")
// ---------------------------------------------------------------------------

/** eMaktab login natijasini sabab kodiga aylantirish. */
function reasonOf(status: string, code?: string): ActivationReason {
  if (status === "invalid_credentials") return "invalid";
  if (status === "captcha_required") return "captcha";
  if (status === "error" && code === "2fa") return "2fa";
  return "error";
}

const ROLE_LABEL_UZ: Record<string, string> = {
  student: "o'quvchi",
  parent: "ota-ona",
  teacher: "o'qituvchi",
};

export type SaveResult =
  | {
      ok: true;
      account: ActivateSaved;
      role: string;
      /** Login turi kutilgan turni bermasa — ogohlantirish (baribir saqlanadi). */
      roleWarn: string | null;
    }
  | { ok: false; error: string; reason: ActivationReason };

export async function saveMemberCredentials(input: {
  session: EmaktabSession;
  teacherLogin: string;
  kind: MemberKind;
  classId: string;
  memberId: string | null;
  accountId: number | null;
  fullName: string;
  login: string;
  password: string;
}): Promise<SaveResult> {
  // eMaktab logini asl ko'rinishida yuboriladi; SQL solishtiruvlarda kichik harf ishlatiladi.
  const login = input.login.trim();
  const password = input.password;

  // 1) HAQIQIY eMaktab orqali tekshirish — login/parol to'g'rimi?
  const res = await loginEmaktab(login, password);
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
    return { ok: false, error: res.message || "eMaktabga ulanib bo'lmadi", reason: "error" };
  }

  // 2) Hisob turi kutilgan turni beradimi? (bloklamaymiz — faqat ogohlantiramiz)
  const actualRole = res.session.role;
  const expectedRole = input.kind === "student" ? "student" : "parent";
  const roleWarn =
    actualRole === expectedRole
      ? null
      : `⚠️ Bu hisob eMaktabda «${ROLE_LABEL_UZ[actualRole] ?? actualRole}» rollida — baribir saqlandi.`;

  const loginKey = input.teacherLogin.toLowerCase();
  const tg = await telegramIdFor(loginKey);
  const fullName = (input.fullName || res.session.fullName || login).slice(0, 255);

  const existing = await findSavedRow({
    loginKey,
    tg,
    kind: input.kind,
    accountId: input.accountId,
    memberId: input.memberId,
    emaktabLogin: login.toLowerCase(),
  });

  const values = {
    teacherLogin: loginKey,
    classId: input.classId || null,
    kind: input.kind,
    fullName,
    emaktabLogin: login,
    emaktabPasswordEnc: encryptSecret(password),
    activatedAt: new Date(),
    lastCheckAt: new Date(),
    lastStatus: "ok",
    lastError: null,
    updatedAt: new Date(),
  };

  let saved: MemberAccount;
  if (existing) {
    // memberId faqat mavjud bo'lsa/almashtirilsa yoziladi (eski yozuvni buzmaymiz).
    const [row] = await db
      .update(memberAccounts)
      .set({ ...values, ...(input.memberId ? { memberId: input.memberId } : {}) })
      .where(eq(memberAccounts.id, existing.id))
      .returning();
    saved = row;
  } else {
    const [row] = await db
      .insert(memberAccounts)
      .values({ teacherTelegramId: tg, ...values, memberId: input.memberId })
      .returning();
    saved = row;
  }

  return { ok: true, account: toSaved(saved), role: actualRole, roleWarn };
}

// ---------------------------------------------------------------------------
// "Barchasini faollashtirish" — haqiqiy eMaktabga navbatma-navbat kirish
// ---------------------------------------------------------------------------

export type RunTarget = { memberId: string; fullName: string; accountId: number | null };

/**
 * Berilgan a'zolarni navbatma-navbat tekshiradi. Vaqt tugasa — qolganlarini
 * `remaining` da qaytaradi (client keyingi so'rovda davom ettiradi).
 */
export async function runActivationBatch(input: {
  teacherLogin: string;
  kind: MemberKind;
  targets: RunTarget[];
  startedAt?: number;
}): Promise<{ outcomes: ActivationOutcome[]; remaining: RunTarget[] }> {
  const startedAt = input.startedAt ?? Date.now();
  const loginKey = input.teacherLogin.toLowerCase();
  const tg = await telegramIdFor(loginKey);
  const list = input.targets.slice(0, ACTIVATION_BATCH);

  // Kerakli yozuvlarni bir marta o'qiymiz (id bo'yicha + memberId bo'yicha).
  const accountIds = list.map((t) => t.accountId).filter((x): x is number => typeof x === "number");
  const memberIds = list.filter((t) => !t.accountId).map((t) => t.memberId);
  const byIdRows = accountIds.length
    ? await db
        .select()
        .from(memberAccounts)
        .where(and(inArray(memberAccounts.id, accountIds), ownerCond(loginKey, tg)))
    : [];
  const byMemberRows = memberIds.length
    ? await db
        .select()
        .from(memberAccounts)
        .where(
          and(
            eq(memberAccounts.kind, input.kind),
            inArray(memberAccounts.memberId, memberIds),
            ownerCond(loginKey, tg),
          ),
        )
    : [];
  const byId = new Map(byIdRows.map((s) => [s.id, s]));
  const byMember = new Map(byMemberRows.map((s) => [s.memberId as string, s]));

  const outcomes: ActivationOutcome[] = [];
  for (const target of list) {
    const acc = (target.accountId ? byId.get(target.accountId) : undefined) ?? byMember.get(target.memberId);
    const base = {
      memberId: target.memberId,
      fullName: target.fullName,
      login: acc?.emaktabLogin ?? null,
      accountId: acc?.id ?? null,
    };

    if (!acc?.emaktabLogin || !acc.emaktabPasswordEnc) {
      outcomes.push({ ...base, ok: false, reason: "no_login", message: "Login/parol saqlanmagan" });
      continue;
    }
    // Vaqt tugayapti — bu va keyingilarini client'ga qoldiramiz (qayta yuboriladi).
    if (Date.now() - startedAt > ACTIVATION_DEADLINE_MS) break;

    let reason: ActivationReason = "ok";
    let message = "";
    let botUrl: string | undefined;
    try {
      const password = decryptSecret(acc.emaktabPasswordEnc);
      const res = await loginEmaktab(acc.emaktabLogin, password);
      if (res.status !== "ok") {
        reason = reasonOf(res.status, "code" in res ? res.code : undefined);
        message = res.message || "Kirib bo'lmadi";
        if (res.status === "error" && res.code === "2fa") botUrl = res.botUrl;
      }
    } catch (error) {
      reason = "error";
      message = error instanceof Error ? error.message.slice(0, 120) : "Xatolik";
    }

    outcomes.push({ ...base, ok: reason === "ok", reason, message: message || undefined, ...(botUrl ? { botUrl } : {}) });

    // Natijani yozib qo'yamiz (keyingi ochilishda status ko'rinadi).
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
        .where(eq(memberAccounts.id, acc.id));
    } catch {
      /* yozuv muvaffaqiyatsiz bo'lsa ham hisobot qaytadi */
    }
  }

  const done = new Set(outcomes.map((o) => o.memberId));
  const remaining = input.targets.filter((t) => !done.has(t.memberId));
  return { outcomes, remaining };
}

/**
 * eMaktab sinf sahifasida ochiq turgan login/parollarni sinab, mos kelganlarini
 * saqlaydi (botdagi avto-biriktirish kabi). Faqat foydalanuvchi bosganda ishlaydi.
 */
export async function autoAttachFromPage(input: {
  session: EmaktabSession;
  teacherLogin: string;
  kind: MemberKind;
  classId: string;
  limit?: number;
}): Promise<{ outcomes: ActivationOutcome[] }> {
  const classes = await teacherClasses(input.session);
  const cl = classes.find((c) => c.classId === input.classId) ?? classes[0];
  if (!cl) return { outcomes: [] };
  const info = await classMembers(input.session, cl.classId, cl.className);
  const members = input.kind === "student" ? info.students : info.parents;
  const saved = await savedAccountsFor(input.teacherLogin, input.kind);
  const { pairs } = matchAccountsToMembers<{ memberId: string; fullName: string }, MemberAccount>(members, saved);
  // Login/paroli allaqachon bor a'zolar — qayta urinilmaydi.
  const targets: Pair[] = pairs.filter(
    (p) => !(p.account?.emaktabLogin && p.account?.emaktabPasswordEnc),
  );
  const outcomes: ActivationOutcome[] = [];
  const limit = input.limit ?? 4;
  const tried = new Set<string>();
  const expected = input.kind === "student" ? "student" : "parent";

  for (const cred of info.credentials.slice(0, 20)) {
    if (outcomes.filter((o) => o.ok).length >= limit) break;
    if (tried.has(cred.login)) continue;
    tried.add(cred.login);
    try {
      const res = await loginEmaktab(cred.login, cred.password);
      if (res.status !== "ok" || res.session.role !== expected) continue;
      const name = res.session.fullName || cred.login;
      const target = targets.find((t) => t.member.fullName.toLowerCase().trim() === name.toLowerCase().trim());
      if (!target) continue;
      const savedRes = await saveMemberCredentials({
        session: input.session,
        teacherLogin: input.teacherLogin,
        kind: input.kind,
        classId: input.classId,
        memberId: target.member.memberId,
        accountId: target.account?.id ?? null,
        fullName: target.member.fullName,
        login: cred.login,
        password: cred.password,
      });
      if (savedRes.ok) {
        outcomes.push({
          memberId: target.member.memberId,
          fullName: target.member.fullName,
          login: cred.login,
          accountId: savedRes.account.id,
          ok: true,
          reason: "ok",
          message: "eMaktab sahifasidan avtomatik biriktirildi",
        });
        targets.splice(targets.indexOf(target), 1);
      }
    } catch {
      /* keyingi credential */
    }
  }
  return { outcomes };
}

/** Bitta saqlangan login yozuvini o'chirish (o'qituvchi o'zi uchun). */
export async function deleteSavedAccount(teacherLogin: string, id: number): Promise<boolean> {
  const loginKey = teacherLogin.toLowerCase();
  const tg = await telegramIdFor(loginKey);
  const rows = await db
    .delete(memberAccounts)
    .where(and(eq(memberAccounts.id, id), ownerCond(loginKey, tg)))
    .returning({ id: memberAccounts.id });
  return rows.length > 0;
}
