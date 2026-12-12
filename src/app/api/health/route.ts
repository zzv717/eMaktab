import { db, dbConfigError } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

// 🩺 Sog'liq tekshiruvi + sxema holati.
//
// `schema` bloki "login/parol yaratish ishlaydimi?" degan savolga javob beradi:
// `userAccounts: false` bo'lsa — jadval hali yaratilmagan, ega panelidagi
// «🔧 Bazani tuzatish» tugmasini bosish kerak.
//
// ⚠️ Hech qanday sir yoki hisob ma'lumoti qaytarilmaydi — faqat jadval bor/yo'q.
export async function GET() {
  if (dbConfigError) {
    return Response.json({ ok: false, db: "error", error: dbConfigError }, { status: 500 });
  }
  try {
    await db.execute(sql`select 1`);
  } catch (error) {
    return Response.json(
      { ok: false, db: "error", error: String(error).slice(0, 300) },
      { status: 500 },
    );
  }

  // Sxema: kerakli jadvallar mavjudmi (to_regclass — jadval bo'lmasa null).
  const tables: Record<string, boolean> = {};
  try {
    const res = await db.execute(sql`
      select
        to_regclass('user_accounts') is not null as user_accounts,
        to_regclass('pwa_accounts') is not null as pwa_accounts,
        to_regclass('member_accounts') is not null as member_accounts,
        to_regclass('bot_users') is not null as bot_users
    `);
    const row = (res.rows[0] ?? {}) as Record<string, unknown>;
    for (const key of ["user_accounts", "pwa_accounts", "member_accounts", "bot_users"]) {
      tables[key] = Boolean(row[key]);
    }
  } catch {
    /* sxema tekshiruvi ixtiyoriy — sog'liq javobi baribir qaytadi */
  }

  const userAccounts = tables.user_accounts === true;
  return Response.json({
    ok: true,
    db: "ok",
    schema: {
      userAccounts,
      // Login/parol yaratish uchun aynan shu jadval kerak.
      canCreateAccounts: userAccounts,
      hint: userAccounts
        ? null
        : "user_accounts yo'q — /owner → «🔧 Bazani tuzatish» tugmasini bosing",
    },
  });
}
