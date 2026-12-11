// ============================================================================
// 🔑 EGA YARATGAN HISOBLAR — sof (DB'siz, tarmoqsiz) yordamchi funksiyalar.
//
// Bu fayl ham serverda (bot, API route'lar), ham brauzerda, ham
// `scripts/verify-parsing.ts` testlarida ishlatiladi — shuning uchun bu yerda
// faqat matn ishlovi bor. Tasodifiy qiymatlar tashqaridan beriladi (`rand`),
// shunda testlar aniq natijaga ega bo'ladi.
//
// Login formati:  <familiya>.<4 belgi>   masalan:  aliyev.k7m2
// Parol formati:  <4 belgi>-<4 belgi>    masalan:  m7kq-9dxt
//
// Bu formatlar ataylab ODDIY: egasi ularni qo'lda ayta oladi, odam esa
// Telegram'dan nusxa ko'chirib kiritadi. Format eMaktab loginlaridan farq
// qiladi (nuqta + tasodifiy 4 belgi), shuning uchun chalkashlik kam.
// ============================================================================

/** Parol va login uchun alifbo — chalkashadigan belgilar (0/O, 1/l/I) YO'Q. */
export const ACCOUNT_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Hisob rollari (o'qituvchi standart — faollashtirish uchun). */
export const ACCOUNT_ROLES = ["teacher", "student", "parent"] as const;
export type AccountRole = (typeof ACCOUNT_ROLES)[number];

export const ACCOUNT_ROLE_LABEL: Record<AccountRole, string> = {
  teacher: "O'qituvchi 📖",
  student: "O'quvchi 🎒",
  parent: "Ota-ona 👪",
};

/** Rolni xavfsiz o'qish — noto'g'ri qiymat "teacher" bo'lib qoladi. */
export function normalizeRole(value: string | null | undefined): AccountRole {
  const v = String(value ?? "").trim().toLowerCase();
  return (ACCOUNT_ROLES as readonly string[]).includes(v) ? (v as AccountRole) : "teacher";
}

/**
 * O'zbek (lotin + kirill) ismlarni ASCII'ga o'giradi.
 * "Aliyev Aziz" → "aliyev aziz", "Алиев Азиз" → "aliev aziz".
 */
export function translitName(input: string): string {
  const map: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z",
    и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
    с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh",
    щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya",
    ў: "o", қ: "q", ғ: "g", ҳ: "h", "ʻ": "", "ʼ": "", "'": "", "`": "", "’": "",
  };
  const lower = String(input ?? "").toLowerCase();
  let out = "";
  for (const ch of lower) out += ch in map ? map[ch] : ch;
  return out
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Ismdan login uchun asos: familiya (birinchi so'z), bo'lmasa first name. */
export function loginBaseFromName(fullName: string): string {
  const words = translitName(fullName).split(" ").filter(Boolean);
  const base = (words[0] ?? "user").slice(0, 24);
  return base || "user";
}

/**
 * Kirish logini: `<familiya>.<tasodifiy 4 belgi>`.
 * `randSuffix` — 4 belgili tasodifiy satr (testlarda qat'iy beriladi).
 */
export function suggestAccountLogin(fullName: string, randSuffix: string): string {
  const base = loginBaseFromName(fullName);
  const suffix = translitName(randSuffix).replace(/[^a-z0-9]/g, "").slice(0, 4) || "0000";
  return `${base}.${suffix}`.slice(0, 64);
}

/** Parol: `xxxx-xxxx` (faqat chalkashmaydigan belgilar). */
export function formatAccountPassword(raw8: string): string {
  const clean = translitName(raw8).replace(/[^a-z0-9]/g, "").slice(0, 8).padEnd(8, "k");
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

/** Parol kuchi yetarlimi (yaratilganda va tekshiruvda ishlatiladi). */
export function isStrongEnoughPassword(password: string): boolean {
  const p = String(password ?? "");
  if (p.length < 8) return false;
  if (!/[a-z]/.test(p)) return false;
  if (!/[0-9]/.test(p)) return false;
  return true;
}

/** Login normalizatsiyasi — solishtirishdan oldin kichik harf va trim. */
export function normalizeAccountLogin(login: string | null | undefined): string {
  return String(login ?? "").trim().toLowerCase();
}

/** Login formati biznikimi (nuqta + 4 belgi bilan tugaydi)? */
export function looksLikeGeneratedLogin(login: string | null | undefined): boolean {
  const l = normalizeAccountLogin(login);
  return /^[a-z0-9][a-z0-9._-]{2,62}\.[a-z0-9]{4}$/.test(l);
}

/** Odamga yuboriladigan tayyor matn (egasi nusxa ko'chirib yuboradi). */
export function accountShareText(input: {
  fullName: string | null;
  login: string;
  password: string;
  appUrl?: string;
}): string {
  const name = (input.fullName ?? "").trim() || "Xush kelibsiz";
  const url = input.appUrl ?? "https://e-maktab-azizbek-9ad4.vercel.app/app";
  return (
    `🔑 <b>eMaktab ilovasi — kirish</b>\n\n` +
    `👤 ${name}\n` +
    `🔐 Login: <code>${input.login}</code>\n` +
    `🔑 Parol: <code>${input.password}</code>\n\n` +
    `📱 Havola: ${url}\n\n` +
    `<i>Parolni hech kimga bermang.</i>`
  );
}
