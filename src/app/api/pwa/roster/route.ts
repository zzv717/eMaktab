// 📋 ODDIY RO'YXAT — ega yaratgan hisob uchun (eMaktab o'qituvchi sessiyasi kerak emas).
//
//   GET  /api/pwa/roster                    → ro'yxat (parolsiz) + statistika
//   POST /api/pwa/roster  {action:"save"}    → ➕ yangi login/parol yoki ✏️ tahrirlash
//   POST /api/pwa/roster  {action:"delete"}  → 🗑 o'chirish
//   POST /api/pwa/roster  {action:"run"}     → ✅ hammasini faollashtirish (bo'laklab)
//
// MUHIM: faqat ega hisobi (session.accountId) ishlatiladi. Har bir login/parol
// haqiqiy login.emaktab.uz orqali tekshiriladi. Parol javobda hech qachon qaytmaydi.
import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/pwa";
import { activeAccountById } from "@/lib/user-accounts";
import {
  deleteEntry,
  listEntries,
  runEntries,
  saveEntry,
  type ListEntry,
} from "@/lib/account-roster";
import type { MemberKind } from "@/lib/activation-utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Faqat ega yaratgan hisobga ruxsat (aks holda oddiy eMaktab sessiyasi). */
async function assertAccount(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return { error: NextResponse.json({ ok: false, error: "Avval kiring" }, { status: 401 }) };
  }
  if (!session.accountId) {
    return {
      error: NextResponse.json(
        {
          ok: false,
          error: "Bu bo'lim ega bergan login/parol uchun. Iltimos, ega bergan login bilan kiring.",
        },
        { status: 403 },
      ),
    };
  }
  const account = await activeAccountById(session.accountId);
  if (!account) {
    return { error: NextResponse.json({ ok: false, error: "Hisob faol emas" }, { status: 403 }) };
  }
  return { accountId: account.id };
}

type Body = {
  action?: "save" | "delete" | "run";
  kind?: string;
  id?: number | null;
  fullName?: string | null;
  login?: string;
  password?: string;
  ids?: number[];
};

export async function GET(req: NextRequest) {
  const gate = await assertAccount(req);
  if ("error" in gate) return gate.error;

  const data = await listEntries(gate.accountId).catch((error: unknown) => ({
    error: error instanceof Error ? error.message.slice(0, 160) : "Ro'yxatni o'qib bo'lmadi",
  }));
  if ("error" in data) {
    return NextResponse.json({ ok: false, error: data.error, db: true }, { status: 503 });
  }
  return NextResponse.json({
    ok: true,
    students: data.students,
    parents: data.parents,
    total: data.all.length,
    // Login/paroli saqlanganlar soni — "Hammasini faollashtirish" uchun
    ready: data.all.filter((e: ListEntry) => e.hasPassword).length,
  });
}

export async function POST(req: NextRequest) {
  const gate = await assertAccount(req);
  if ("error" in gate) return gate.error;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const kind: MemberKind = body.kind === "parent" ? "parent" : "student";

  // 🗑 O'chirish
  if (body.action === "delete") {
    if (!body.id) return NextResponse.json({ ok: false, error: "Yozuv tanlanmadi" }, { status: 400 });
    const deleted = await deleteEntry(gate.accountId, body.id).catch(() => false);
    return NextResponse.json(
      deleted ? { ok: true, deleted: true } : { ok: false, error: "Yozuv topilmadi" },
      { status: deleted ? 200 : 404 },
    );
  }

  // ✅ Hammasini faollashtirish — bo'laklab
  if (body.action === "run") {
    const ids = Array.isArray(body.ids) ? body.ids.filter((n) => typeof n === "number") : [];
    if (ids.length === 0) return NextResponse.json({ ok: true, outcomes: [], remainingIds: [] });
    const res = await runEntries({ accountId: gate.accountId, ids }).catch((error: unknown) => ({
      error: error instanceof Error ? error.message.slice(0, 160) : "Tekshirib bo'lmadi",
    }));
    if ("error" in res) return NextResponse.json({ ok: false, error: res.error }, { status: 503 });
    return NextResponse.json({ ok: true, outcomes: res.outcomes, remainingIds: res.remainingIds });
  }

  // ➕ Yangi qo'shish / ✏️ tahrirlash
  const login = (body.login ?? "").trim();
  const password = body.password ?? "";
  // ✏️ Tahrirlashda parol bo'sh bo'lishi mumkin — saqlangan parol qoladi.
  if (!login || (!password && !body.id)) {
    return NextResponse.json({ ok: false, error: "Login va parolni kiriting" }, { status: 400 });
  }

  const res = await saveEntry({
    accountId: gate.accountId,
    kind,
    id: body.id ?? null,
    fullName: body.fullName ?? null,
    login,
    password,
  }).catch((error: unknown) => ({
    ok: false as const,
    error: error instanceof Error ? error.message.slice(0, 160) : "Saqlab bo'lmadi",
    reason: "error" as const,
  }));

  if (!res.ok) {
    // 2FA — parol to'g'ri, lekin tasdiqlash kerak; saqlangan, xabar bilan qaytadi.
    const status = res.reason === "invalid" ? 400 : res.reason === "captcha" ? 429 : 502;
    return NextResponse.json({ ok: false, error: res.error, reason: res.reason }, { status });
  }
  return NextResponse.json({
    ok: true,
    entry: res.entry,
    role: res.role,
    roleWarn: res.roleWarn,
    verified: res.verified,
    message: res.verified
      ? "✅ Login/parol eMaktabda tekshirildi va saqlandi"
      : "💾 Saqlandi — 2FA tasdiqlanishi kerak (bot orqali)",
  });
}
