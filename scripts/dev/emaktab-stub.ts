// 🧪 Smoke-test uchun eMaktab stub'i — HAQIQIY tarmoqqa chiqmaydi.
// Faqat scripts/dev/api-smoke.ts ishlatadi (@/lib/emaktab import hook orqali almashtiriladi).

export class EmaktabAuthError extends Error {
  constructor(message = "auth") {
    super(message);
    this.name = "EmaktabAuthError";
  }
}
export class EmaktabApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmaktabApiError";
  }
}

const PASSWORDS = new Map<string, string>([
  ["ustoz", "ustoz-pass"],
  ["ali1", "good-pass"],
  ["ota1", "ota-pass"],
  ["ota2", "ota-pass"],
]);
const BAD = new Set<string>();
// 2FA talab qiladigan loginlar — HAQIQIY eMaktabdagi __2FA__ sahifasini taqlid qiladi.
const NEEDS_2FA = new Set<string>();

export function setNeeds2fa(login: string, on = true): void {
  const key = login.trim().toLowerCase();
  if (on) NEEDS_2FA.add(key);
  else NEEDS_2FA.delete(key);
}

export function setPassword(old: string, next: string): void {
  for (const [login, pass] of PASSWORDS.entries()) {
    if (pass === old) PASSWORDS.set(login, next);
  }
}

export function setBadLogin(login: string): void {
  BAD.add(login);
}

const NAMES_BY_LOGIN_STUB: Record<string, { role: string; fullName: string }> = {
  ustoz: { role: "teacher", fullName: "Ustoz Ustozov" },
  ali1: { role: "student", fullName: "Ali Valiyev" },
  ota1: { role: "parent", fullName: "Valiyev Ota" },
  ota2: { role: "parent", fullName: "Tursunov Ota" },
};

function session(login: string, role: string, fullName: string, cookies?: Record<string, string>) {
  return {
    // Tasdiqlangan sessiyada 2FA jar'i ham saqlanadi (haqiqiy eMaktab kabi).
    cookies: { UZDnevnikAuth_a: "stub-cookie", t0: "stub", ...(cookies ?? {}) },
    userId: "777",
    role,
    fullName,
    active: { personId: "1", schoolId: "555", groupId: "555", fullName, schoolName: "1-maktab", groupName: "9-A" },
    persons: [],
    classTeacherGroupIds: ["555"],
  } as never;
}

export async function loginEmaktab(login: string, password: string) {
  const key = login.trim().toLowerCase();
  if (BAD.has(key) || PASSWORDS.get(key) !== password) {
    return { status: "invalid_credentials", message: "Login yoki parol noto'g'ri." } as const;
  }
  const rule = NAMES_BY_LOGIN_STUB[key];
  if (!rule) return { status: "invalid_credentials", message: "Login yoki parol noto'g'ri." } as const;
  if (NEEDS_2FA.has(key)) {
    return {
      status: "error",
      code: "2fa",
      botUrl: "https://t.me/emaktab_auth_bot",
      // Haqiqiy eMaktab kabi: 2FA sahifasida "yarim tasdiqlangan" jar qoladi.
      cookies: { UZDnevnikAuth2fa: `pending-${key}` },
      message: "eMaktab hisobingizni tasdiqlashni so'ramoqda.",
    } as const;
  }
  return { status: "ok", session: session(key, rule.role, rule.fullName) } as const;
}

/**
 * Saqlangan cookie'lardan sessiya (haqiqiy eMaktab kabi).
 * Cookie eskirgan bo'lsa EmaktabAuthError tashlaydi — bu ham kerak, chunki
 * "2FA o'tmagan hisob" da eski cookie ishlamasligi kerak.
 */
export async function sessionFromCookies(cookies: Record<string, string>, login: string) {
  const key = login.trim().toLowerCase();
  // BAD yoki 2FA kutilayotgan login — kesh sessiyasi ham yaroqsiz.
  if (BAD.has(key) || NEEDS_2FA.has(key)) throw new EmaktabAuthError("auth");
  const rule = NAMES_BY_LOGIN_STUB[key];
  if (!rule || !cookies?.UZDnevnikAuth_a) throw new EmaktabAuthError("auth");
  return session(key, rule.role, rule.fullName);
}

export async function fetchTeacherGroups() {
  return [{ classId: "555", className: "9-A", isClassTeacher: true, subjects: ["Matematika"] }];
}

export async function fetchTeacherClasses() {
  return [{ classId: "555", className: "9-A" }];
}

export type ClassMember = { memberId: string; fullName: string };
export type ClassInfo = {
  classId: string;
  className: string;
  students: ClassMember[];
  parents: ClassMember[];
  staff: ClassMember[];
  credentials: Array<{ login: string; password: string }>;
  activationLinks: string[];
};

let classCache: Promise<ClassInfo> | null = null;

// Ro'yxat HTML'ini o'zimiz parse qilamiz: anchor ichidagi "user=NNN" va matn (ism).
function anchors(html: string): Array<{ id: string; text: string }> {
  const out: Array<{ id: string; text: string }> = [];
  const re = /<a\b[^>]*href="[^"]*user=(\d+)[^"]*"[^>]*>([^<]*)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push({ id: m[1], text: m[2].trim() });
  return out;
}

function ulMembers(html: string, className: string) {
  // Probe'da bo'lgani kabi — token chegarasi bilan (peopleS ≠ peopleSmall).
  const ul = html.match(
    new RegExp(`<ul[^>]*class="(?:[^"]*\\s)?${className}(?:\\s[^"]*)?"[^>]*>([\\s\\S]*?)<\\/ul>`, "i"),
  );
  if (!ul) return [];
  return anchors(ul[1]).map((a) => ({ memberId: a.id, fullName: a.text }));
}

export async function fetchClassMembers(_session: unknown, classId: string, className: string): Promise<ClassInfo> {
  if (!classCache) {
    classCache = (async () => {
      const { pageGet } = await import("../../src/lib/emaktab");
      const main = await pageGet({} as never, "https://schools.emaktab.uz/v2/class?class=555");
      const parentsHtml = await pageGet(
        {} as never,
        "https://schools.emaktab.uz/v2/class?class=555&view=members&group=parents",
      );
      // Xuddi src/lib/emaktab.ts fetchClassMembers kabi: o'quvchi/xodimlar
      // ota-onalar ro'yxatidan ayiriladi, keyin dedupe qilinadi.
      const staff = ulMembers(main, "peopleS");
      const students = ulMembers(main, "peopleSmall");
      const exclude = new Set([...students, ...staff].map((m) => m.memberId));
      const parentsAll = [...anchors(main), ...anchors(parentsHtml)]
        .filter((a) => !exclude.has(a.id))
        .map((a) => ({ memberId: a.id, fullName: a.text }));
      const seen = new Set<string>();
      const parents = parentsAll.filter((p) => (seen.has(p.memberId) ? false : (seen.add(p.memberId), true)));
      return { classId: "555", className: "9-A", students, parents, staff, credentials: [], activationLinks: [] };
    })();
  }
  const info = await classCache;
  return { ...info, classId, className };
}


/**
 * 🔐 Bot tasdiqlagach sessiyani tiklash (haqiqiy `resumeAfterConfirm` ning stub'i).
 *
 * Haqiqiy eMaktabda: 2FA jar'i bilan login sahifasi ochiladi va tasdiqlangan
 * qurilma avtomatik kiradi. Stub'da: jar'da `UZDnevnikAuth2fa` bo'lsa va login
 * 2FA ro'yxatidan CHIQARILGAN bo'lsa (ya'ni bot tasdiqlagan) — sessiya beriladi.
 */
export async function resumeAfterConfirm(
  cookies: Record<string, string>,
  login: string,
): Promise<
  | { status: "ok"; session: Awaited<ReturnType<typeof session>> }
  | { status: "error"; message: string; code?: "2fa"; botUrl?: string; cookies?: Record<string, string> }
> {
  const key = login.trim().toLowerCase();
  if (!cookies || Object.keys(cookies).length === 0) {
    return { status: "error", message: "Tasdiqlash sessiyasi yo'q" };
  }
  // Hali tasdiqlanmagan (2FA ro'yxatida) → yana pending.
  if (NEEDS_2FA.has(key)) {
    return {
      status: "error",
      code: "2fa",
      botUrl: "https://t.me/emaktab_auth_bot",
      cookies,
      message: "Bot hali tasdiqlashni qabul qilmagan.",
    };
  }
  // Tasdiqlangan → sessiya (2FA cookie'si "qurilma eslab qolindi" belgisi).
  const rule = NAMES_BY_LOGIN_STUB[key];
  if (!rule) return { status: "error", message: "Hisob topilmadi" };
  return { status: "ok", session: session(key, rule.role, rule.fullName, { ...cookies }) };
}

/** Bot "tasdiqladi" deb belgilash (test uchun). */
export function confirmInBot(login: string): void {
  NEEDS_2FA.delete(login.trim().toLowerCase());
}
