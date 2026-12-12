import { NextRequest, NextResponse } from "next/server";
import { runSchemaMigration } from "@/lib/schema-migrate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Bazaviy jadvalni masofadan to'g'rilash (idempotent — bir necha marta ishlatish mumkin).
//
// Nima uchun kerak: schema yangilanganda (masalan bot_users ga classes_json qo'shilganda)
// bazadagi jadval eski qoladi va so'rovlar "column ... does not exist" xatosi bilan yiqiladi.
// Bu endpoint aynan shu ishni bajaradi — `npm run db:push` ga teng.
//
// Himoya: ?secret= TELEGRAM_WEBHOOK_SECRET bilan mos bo'lishi shart.
//
// ⚠️ Agar secret unutilgan bo'lsa — ega panelidagi "🔧 Baza tuzatish" tugmasidan
// foydalaning (POST /api/owner/migrate — ega sessiyasi bilan).

export async function GET(req: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const given = req.nextUrl.searchParams.get("secret");
  if (!secret || given !== secret) {
    return NextResponse.json(
      {
        ok: false,
        error: "forbidden",
        webhookSecretConfigured: Boolean(secret),
        // Nima qilish kerak — aniq yo'l ko'rsatamiz
        hint:
          "Secret mos kelmadi. Undan osonroq yo'l: /owner sahifasida ega sifatida kiring va " +
          "«🔧 Bazani tuzatish» tugmasini bosing (secret kerak emas).",
        easierPath: "/owner",
      },
      { status: 403 },
    );
  }

  const report = await runSchemaMigration();

  return NextResponse.json({
    ok: report.ok,
    results: report.results,
    passed: report.passed,
    failed: report.failed,
    userAccountsExists: report.userAccountsExists,
    userAccountsColumns: report.userAccountsColumns,
  });
}
