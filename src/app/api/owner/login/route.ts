// 🔐 EGA paneli — kirish (maxfiy login + parol + tasdiqlash kodi).
//
// Muvaffaqiyatli bo'lsa 12 soatlik `owner_sid` cookie yoziladi.
// Keyingi so'rovlar (accounts/*) faqat shu cookie bilan ishlaydi.
import { NextRequest, NextResponse } from "next/server";
import {
  checkOwnerSecrets,
  diagnoseOwnerInput,
  issueOwnerCookie,
  readOwner,
  clearOwnerCookie,
} from "@/lib/owner-session";
import { sysSecretsConfigured } from "@/lib/system-admin";
import { encryptionKeyConfigured } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const owner = readOwner(req);
  // Sozlanganmi — sahifa kerakli ko'rsatmani darhol ko'rsatishi uchun.
  const configured = sysSecretsConfigured();
  return NextResponse.json({
    ok: true,
    authed: Boolean(owner),
    configured: configured.ok,
    missing: configured.missing,
  });
}

export async function POST(req: NextRequest) {
  let body: { login?: string; password?: string; code?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Noto'g'ri so'rov" }, { status: 400 });
  }
  const check = checkOwnerSecrets(body);
  if (!check.ok) {
    // Diagnostika: qaysi maydon mos kelmadi (qiymatlar OSHKOR QILINMAYDI).
    const diag = diagnoseOwnerInput(body);
    return NextResponse.json(
      { ok: false, error: check.error ?? "Kirish rad etildi", diag },
      { status: 401 },
    );
  }
  // Sessiya cookie shifrlanadi — kalit bo'lmasa aniq xabar (500 emas).
  if (!encryptionKeyConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "ENCRYPTION_KEY serverda sozlanmagan — sessiya ochib bo'lmadi. " +
          "Vercel → Settings → Environment Variables da ENCRYPTION_KEY ni qo'shing, so'ng redeploy qiling.",
      },
      { status: 503 },
    );
  }
  const res = NextResponse.json({ ok: true });
  issueOwnerCookie(res, (body.login ?? "").trim().slice(0, 32));
  return res;
}

/** Chiqish. */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  clearOwnerCookie(res);
  return res;
}
