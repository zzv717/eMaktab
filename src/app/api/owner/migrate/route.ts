// 🔧 BAZANI TUZATISH — ega sessiyasi bilan, secret yozish shart emas.
//
// Muammo: /api/admin/migrate-schema ?secret= talab qiladi, lekin ega
// TELEGRAM_WEBHOOK_SECRET ni bilmasligi mumkin (va bilishi shart emas).
// Natijada "forbidden" keladi, jadval yaratilmaydi va login/parol yaratish
// "serverda xatolik" beradi.
//
// Yechim: ega panelida "🔧 Bazani tuzatish" tugmasi shu endpointni chaqiradi.
// Himoya — ega cookie'si (owner_sid), ya'ni faqat egadan boshqa hech kim
// ishga tushira olmaydi. Migratsiya idempotent, shuning uchun takroriy
// chaqiruv zararsiz.
import { NextRequest, NextResponse } from "next/server";
import { readOwner } from "@/lib/owner-session";
import { migrationAdvice, runSchemaMigration } from "@/lib/schema-migrate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!readOwner(req)) {
    return NextResponse.json(
      { ok: false, error: "Ruxsat yo'q — ega sifatida kiring", needsOwner: true },
      { status: 401 },
    );
  }

  try {
    const report = await runSchemaMigration();
    return NextResponse.json({
      ok: report.ok,
      passed: report.passed,
      failed: report.failed,
      // Login/parol yaratish ishlashi uchun shu true bo'lishi shart
      userAccountsExists: report.userAccountsExists,
      userAccountsColumns: report.userAccountsColumns,
      // Faqat yiqilganlarni qaytaramiz — javob kichik bo'lsin
      failures: report.results.filter((r) => !r.ok),
      // 🔍 Amaliy maslahat: "nima qilish kerak" (texnik matn o'rniga)
      advice: report.ok
        ? null
        : migrationAdvice(report.results.find((r) => !r.ok)?.error ?? ""),
      error: report.ok
        ? undefined
        : `${report.failed} ta amal bajarilmadi — pastdagi ro'yxatga qarang`,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: `Migratsiya bajarilmadi: ${String(error).slice(0, 200)}`,
        db: true,
      },
      { status: 503 },
    );
  }
}
