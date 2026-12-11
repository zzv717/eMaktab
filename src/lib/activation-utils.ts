// ============================================================================
// ✅ Faollashtirish — sof (DB'siz, tarmoqsiz) yordamchi funksiyalar.
//
// Bu fayl ham serverda (API route'lar), ham brauzerda (PWA paneli), ham
// `scripts/verify-parsing.ts` testlarida ishlatiladi — shuning uchun bu yerda
// faqat hisob-kitob va matn ishlovi bor. DB va eMaktab so'rovlari
// `src/lib/pwa-activation.ts` da.
// ============================================================================

export type MemberKind = "student" | "parent";

export const KIND_LABEL: Record<MemberKind, string> = {
  student: "O'quvchilar",
  parent: "Ota-onalar",
};

/** Bitta a'zo haqida gapirganda: "24 ta o'quvchidan ..." */
export const KIND_FROM: Record<MemberKind, string> = {
  student: "o'quvchidan",
  parent: "ota-onadan",
};

/** Bo'limga mos hisob turi xatosi uchun. */
export const KIND_ACCOUNT: Record<MemberKind, string> = {
  student: "o'quvchi",
  parent: "ota-ona",
};

/** Parol hech qachon oshkor bo'lmaydi — uzunligi ham bilinmaydigan doimiy niqob. */
export const PASSWORD_MASK = "••••••";

export type ActivationReason = "ok" | "invalid" | "captcha" | "no_login" | "error" | "2fa";

/** Bitta a'zoni faollashtirish natijasi (client'ga shu ko'rinishda qaytadi). */
export type ActivationOutcome = {
  memberId: string;
  fullName: string;
  /** Qaysi login bilan urinildi (parol hech qachon yuborilmaydi). */
  login: string | null;
  accountId: number | null;
  ok: boolean;
  reason: ActivationReason;
  message?: string;
  /** 2FA bo'lsa — rasmiy tasdiqlash boti havolasi. */
  botUrl?: string;
};

/** Ro'yxatdagi a'zo (client'ga shu ko'rinishda qaytadi). */
export type ActivateMember = {
  memberId: string;
  fullName: string;
  accountId: number | null;
  login: string | null;
  hasPassword: boolean;
  activatedAt: string | null;
};

/** Sinf ro'yxatiga moslanmagan saqlangan login (baribir tahrirlash mumkin). */
export type ActivateSaved = {
  id: number;
  memberId: string | null;
  fullName: string | null;
  login: string | null;
  hasPassword: boolean;
  activatedAt: string | null;
};

export type ActivateClass = {
  classId: string;
  className: string;
  isClassTeacher: boolean;
};

/** "24 ta o'quvchidan 21 tasi kirdi" — hisobot sarlavhasi va sanoqlar. */
export type ActivationSummary = {
  total: number;
  done: number;
  ok: number;
  invalid: number;
  captcha: number;
  noLogin: number;
  errors: number;
  /** Tasdiqlash (2FA) kutilayotganlar soni. */
  twofa: number;
  /** Hammasi kirdi (va hammasi tekshirildi). */
  complete: boolean;
  headline: string;
};

export type MemberLite = { memberId: string; fullName: string };
export type AccountLite = { id: number; memberId: string | null; fullName: string | null };

/**
 * Ismlarni solishtirish uchun normallashtirish:
 * katta/kichik harf, ortiqcha bo'shliq va `ʻ ʼ ' ` ` kabi apostroflar farq qilmaydi.
 */
export function normalizeName(name: string | null | undefined): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[ʻʼ’‘'`´]/g, "")
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Ismlar mos keladimi: to'liq tenglik yoki qisqaroq F.I.Sh. tokenlari
 * (kamida 2 ta) ikkinchisining ichida uchraydi. Bitta token bo'lsa — faqat tenglik.
 */
export function namesLikelyMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = na.split(" ").filter(Boolean);
  const tb = nb.split(" ").filter(Boolean);
  if (ta.length === 0 || tb.length === 0) return false;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return short.length >= 2 && short.every((t) => long.includes(t));
}

/**
 * Sinfdagi a'zolarni saqlangan loginlar bilan bog'lash.
 * 1) avval memberId (aniq) bo'yicha;
 * 2) keyin — memberId yo'q yozuvlarni ism bo'yicha (bittasi faqat bir marta ishlatiladi).
 * Qolganlari `unmatched` — ularni panelda alohida ko'rsatamiz (tahrirlash uchun).
 */
export function matchAccountsToMembers<M extends MemberLite, A extends AccountLite>(
  members: M[],
  accounts: A[],
): { pairs: Array<{ member: M; account: A | null }>; unmatched: A[] } {
  const byMemberId = new Map<string, A>();
  for (const a of accounts) {
    if (a.memberId) byMemberId.set(a.memberId, a);
  }
  const used = new Set<number>();
  const nameOnly = accounts.filter((a) => !a.memberId);
  const pairs = members.map((member) => {
    let account: A | null = byMemberId.get(member.memberId) ?? null;
    if (!account) {
      account =
        nameOnly.find((a) => !used.has(a.id) && namesLikelyMatch(a.fullName, member.fullName)) ?? null;
    }
    if (account) used.add(account.id);
    return { member, account };
  });
  const unmatched = accounts.filter((a) => !used.has(a.id));
  return { pairs, unmatched };
}

/** Faollashtirish natijalaridan hisobot (sarlavha + toifalar bo'yicha sanoq). */
export function activationSummary(
  kind: MemberKind,
  total: number,
  results: ActivationOutcome[],
): ActivationSummary {
  const ok = results.filter((r) => r.ok).length;
  const invalid = results.filter((r) => !r.ok && r.reason === "invalid").length;
  const captcha = results.filter((r) => !r.ok && r.reason === "captcha").length;
  const noLogin = results.filter((r) => !r.ok && r.reason === "no_login").length;
  const errors = results.filter((r) => !r.ok && r.reason === "error").length;
  const twofa = results.filter((r) => !r.ok && r.reason === "2fa").length;
  const done = results.length;
  const complete = total > 0 && done >= total && ok === total;
  const prefix = complete ? "🎉 " : "";
  const headline =
    done === 0
      ? "Tekshirish boshlanmadi"
      : `${prefix}${total} ta ${KIND_FROM[kind]} ${ok} tasi kirdi`;
  return { total, done, ok, invalid, captcha, noLogin, errors, twofa, complete, headline };
}

/** Sanoqlar bo'yicha qisqa izohlar (panelda ko'rsatiladi). */
export function summaryNotes(summary: ActivationSummary): string[] {
  const notes: string[] = [];
  if (summary.invalid > 0) notes.push(`${summary.invalid} tasida login yoki parol xato`);
  if (summary.captcha > 0)
    notes.push(`${summary.captcha} tasida eMaktab captcha so'radi — 1–2 daqiqadan keyin qayta urinib ko'ring`);
  if (summary.twofa > 0) {
    notes.push(
      `${summary.twofa} tasida eMaktab tasdiqlashni so'rayapti — «🤖 Botga o'tish» orqali telefon raqamini tasdiqlang`,
    );
  }
  if (summary.noLogin > 0) notes.push(`${summary.noLogin} tasida login/parol saqlanmagan`);
  if (summary.errors > 0) notes.push(`${summary.errors} tasida boshqa xatolik`);
  if (summary.done < summary.total) notes.push(`${summary.total - summary.done} tasi tekshirilmadi`);
  return notes;
}

/** Sabab kodi → o'zbekcha yorliq (xato ro'yxatida). */
export function reasonLabel(reason: ActivationReason): string {
  switch (reason) {
    case "invalid":
      return "login yoki parol xato";
    case "captcha":
      return "captcha so'radi";
    case "no_login":
      return "login/parol yo'q";
    case "error":
      return "xatolik";
    case "2fa":
      return "tasdiqlash kerak (2FA)";
    default:
      return "";
  }
}
