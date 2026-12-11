// 🔐 EGA paneli — kirish (maxfiy login + parol + tasdiqlash kodi).
//
// Muvaffaqiyatli bo'lsa 12 soatlik `owner_sid` cookie yoziladi.
// Keyingi so'rovlar (accounts/*) faqat shu cookie bilan ishlaydi.
import { NextRequest, NextResponse } from "next/server";
import { checkOwnerSecrets, issueOwnerCookie, readOwner, clearOwnerCookie } from "@/lib/owner-session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const owner = readOwner(req);
  return NextResponse.json({ ok: true, authed: Boolean(owner) });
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
    return NextResponse.json({ ok: false, error: check.error ?? "Kirish rad etildi" }, { status: 401 });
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
