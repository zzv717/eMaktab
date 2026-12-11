// 🔐 EGA paneli — kirish hisoblarini yaratish / ro'yxat / yangilash.
//
//   GET    /api/owner/accounts                 → faol hisoblar (parolsiz)
//   POST   /api/owner/accounts                 → yangi login+parol
//          { action: "create", fullName, role, login?, password?, emaktabLogin?, emaktabPassword? }
//   POST   /api/owner/accounts                 → parolni yangilash
//          { action: "rotate", id }
//   POST   /api/owner/accounts                 → hisobni bekor qilish
//          { action: "revoke", id }
//   POST   /api/owner/accounts                 → eMaktab live tekshiruvi
//          { action: "verify-emaktab", login, password }
import { NextRequest, NextResponse } from "next/server";
import { readOwner } from "@/lib/owner-session";
import {
  attachEmaktabCredentials,
  createAccount,
  describeAccountDbError,
  listAccounts,
  revokeAccount,
  rotatePassword,
} from "@/lib/user-accounts";
import { loginEmaktab } from "@/lib/emaktab";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function deny() {
  return NextResponse.json({ ok: false, error: "Ruxsat yo'q" }, { status: 401 });
}

export async function GET(req: NextRequest) {
  if (!readOwner(req)) return deny();
  try {
    const accounts = await listAccounts();
    return NextResponse.json({ ok: true, accounts });
  } catch (error) {
    // 500 o'rniga aniq sabab (jadval yo'q / URL xato / h.k.)
    return NextResponse.json(
      { ok: false, error: describeAccountDbError(error), db: true },
      { status: 503 },
    );
  }
}

type Body = {
  action?: "create" | "rotate" | "revoke" | "verify-emaktab";
  fullName?: string;
  role?: string;
  login?: string;
  password?: string;
  id?: number;
  emaktabLogin?: string;
  emaktabPassword?: string;
};

export async function POST(req: NextRequest) {
  if (!readOwner(req)) return deny();
  try {
    return await handlePost(req);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: describeAccountDbError(error), db: true },
      { status: 503 },
    );
  }
}

async function handlePost(req: NextRequest) {

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  if (body.action === "create") {
    const created = await createAccount({
      fullName: body.fullName,
      role: body.role,
      login: body.login,
      password: body.password,
    });
    if (!created.ok) return NextResponse.json({ ok: false, error: created.error }, { status: 400 });

    let roleWarn: string | null = null;
    if (body.emaktabLogin && body.emaktabPassword) {
      const check = await loginEmaktab(body.emaktabLogin.trim(), body.emaktabPassword);
      if (check.status !== "ok") {
        roleWarn =
          check.status === "invalid_credentials"
            ? "⚠️ eMaktab login/paroli xato — hisob yaratildi, ammo eMaktab hisobi bog'lanmadi"
            : `⚠️ eMaktab bog'lanmadi: ${check.message}`;
      } else {
        await attachEmaktabCredentials(created.account.id, body.emaktabLogin.trim(), body.emaktabPassword);
      }
    }
    return NextResponse.json({ ok: true, account: created.account, password: created.password, roleWarn });
  }

  if (body.action === "rotate") {
    if (!body.id) return NextResponse.json({ ok: false, error: "Hisob tanlanmadi" }, { status: 400 });
    const r = await rotatePassword(body.id);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 404 });
    return NextResponse.json({ ok: true, password: r.password });
  }

  if (body.action === "revoke") {
    if (!body.id) return NextResponse.json({ ok: false, error: "Hisob tanlanmadi" }, { status: 400 });
    const done = await revokeAccount(body.id);
    return NextResponse.json(
      done ? { ok: true, revoked: true } : { ok: false, error: "Hisob topilmadi" },
      { status: done ? 200 : 404 },
    );
  }

  if (body.action === "verify-emaktab") {
    const login = (body.emaktabLogin ?? body.login ?? "").trim();
    const password = body.emaktabPassword ?? body.password ?? "";
    if (!login || !password) {
      return NextResponse.json({ ok: false, error: "eMaktab login va parolini kiriting" }, { status: 400 });
    }
    const check = await loginEmaktab(login, password).catch(() => null);
    if (!check) return NextResponse.json({ ok: false, error: "eMaktabga ulanib bo'lmadi" }, { status: 502 });
    if (check.status === "ok") {
      const role = check.session.role;
      const fullName = check.session.fullName;
      let attached = false;
      if (body.id) attached = await attachEmaktabCredentials(body.id, login, password);
      return NextResponse.json({ ok: true, role, fullName, attached });
    }
    if (check.status === "error" && check.code === "2fa") {
      return NextResponse.json({
        ok: false,
        needs2fa: true,
        botUrl: check.botUrl,
        error: check.message,
      });
    }
    return NextResponse.json(
      { ok: false, error: check.status === "invalid_credentials" ? "Login yoki parol xato" : check.message },
      { status: 400 },
    );
  }

  return NextResponse.json({ ok: false, error: "Amal tanlanmadi" }, { status: 400 });
}
