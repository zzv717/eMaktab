// 🔐 EGA PANELI — login+parol generatsiyasi (serverda) va hisoblar boshqaruvi.
//
// Faqat ega (maxfiy tizim login + parol + tasdiqlash kodi) kira oladi.
// Ega odam uchun login+parol yaratadi va nusxa ko'chirib yuboradi.
// Parol faqat YARATILGANDA ko'rsatiladi — keyin hech qachon qaytarilmaydi.
"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../app/api";

type Account = {
  id: number;
  login: string;
  fullName: string | null;
  role: string;
  activationOnly: boolean;
  emaktabLogin: string | null;
  hasEmaktab: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

type Created = { login: string; password: string; fullName: string | null };

const card = "rounded-3xl bg-white p-5 shadow-[0_12px_36px_rgba(15,23,42,0.08)]";
const input =
  "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const btn = "rounded-2xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50";

const ROLE_LABEL: Record<string, string> = {
  teacher: "O'qituvchi 📖",
  student: "O'quvchi 🎒",
  parent: "Ota-ona 👪",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

export default function OwnerClient() {
  // Kirish
  const [authed, setAuthed] = useState<boolean | null>(null);
  // Serverda ENV (SYS_LOGIN/SYS_PASS/SYS_2FA) sozlanganmi?
  const [configured, setConfigured] = useState(true);
  const [missing, setMissing] = useState<string[]>([]);
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  // Hisoblar
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 🔍 Qaysi maydon mos kelmadi (qiymatlar ko'rsatilmaydi — faqat uzunlik/belgi).
  const [diag, setDiag] = useState<{
    loginOk: boolean;
    passOk: boolean;
    codeOk: boolean;
    envLengths: { login: number; pass: number; code: number };
    givenLengths: { login: number; pass: number; code: number };
    hints: string[];
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  // Baza/migratsiya muammosi (500 o'rniga aniq ko'rsatma)
  const [dbErr, setDbErr] = useState("");
  const [fixing, setFixing] = useState(false);
  const [dbFixMsg, setDbFixMsg] = useState("");

  // Yangi hisob formasi
  const [fName, setFName] = useState("");
  const [fRole, setFRole] = useState("teacher");
  const [fEmLogin, setFEmLogin] = useState("");
  const [fEmPassword, setFEmPassword] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState("");

  const loadAccounts = useCallback(async () => {
    const r = await api<{ ok: boolean; accounts?: Account[]; error?: string; db?: boolean }>("/api/owner/accounts");
    if (r.ok && r.accounts) {
      setAccounts(r.accounts);
      setDbErr("");
      return;
    }
    if (r.db) setDbErr(r.error ?? "Baza xatosi");
    else if (r.error) setError(r.error);
  }, []);

  // 🔧 Bazani tuzatish — ega sessiyasi bilan, secret kerak emas.
  const fixDb = useCallback(async () => {
    setFixing(true);
    setDbFixMsg("");
    try {
      const r = await api<{
        ok: boolean;
        passed?: number;
        failed?: number;
        userAccountsExists?: boolean;
        failures?: { name: string; error?: string }[];
        advice?: string | null;
        error?: string;
      }>("/api/owner/migrate", {}, "POST");
      if (r.ok && r.userAccountsExists) {
        setDbFixMsg(
          `✅ Baza tayyor: ${r.passed ?? 0} ta amal bajarildi. ` +
            "Endi login/parol yaratish ishlaydi.",
        );
        setDbErr("");
        await loadAccounts();
        return;
      }
      const failedLines = (r.failures ?? [])
        .slice(0, 5)
        .map((f) => `• ${f.name}: ${f.error ?? "xato"}`)
        .join("\n");
      setDbFixMsg(
        (r.error ? `⚠️ ${r.error}` : "⚠️ Ba'zi amallar bajarilmadi.") +
          (r.advice ? `\n\n👉 ${r.advice}` : "") +
          (failedLines ? `\n\n${failedLines}` : "") +
          (r.userAccountsExists === false ? "\n\nuser_accounts jadvali hali yaratilmadi." : ""),
      );
    } catch {
      setDbFixMsg("⚠️ Serverga ulanib bo'lmadi — qayta urinib ko'ring.");
    } finally {
      setFixing(false);
    }
  }, [loadAccounts]);

  useEffect(() => {
    (async () => {
      const r = await api<{ ok: boolean; authed?: boolean; configured?: boolean; missing?: string[] }>(
        "/api/owner/login",
      );
      setConfigured(r.configured !== false);
      setMissing(r.missing ?? []);
      setAuthed(Boolean(r.authed));
      if (r.authed) await loadAccounts();
    })();
  }, [loadAccounts]);

  const doLogin = async () => {
    setBusy(true);
    setError("");
    setDiag(null);
    const r = await api<{
      ok: boolean;
      error?: string;
      diag?: NonNullable<typeof diag>;
    }>("/api/owner/login", { login, password, code }, "POST");
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "Kirish rad etildi");
      setDiag(r.diag ?? null);
      return;
    }
    setPassword("");
    setCode("");
    setAuthed(true);
    await loadAccounts();
  };

  const doCreate = async () => {
    if (!fName.trim()) {
      setError("Ism-familiyani kiriting");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setVerifyMsg("");
    setDbErr("");
    const r = await api<{
      ok: boolean;
      error?: string;
      db?: boolean;
      account?: Account;
      password?: string;
      roleWarn?: string | null;
    }>("/api/owner/accounts", {
      action: "create",
      fullName: fName.trim(),
      role: fRole,
      emaktabLogin: fEmLogin.trim() || undefined,
      emaktabPassword: fEmPassword || undefined,
    }, "POST");
    setBusy(false);
    if (!r.ok || !r.account || !r.password) {
      if (r.db) setDbErr(r.error ?? "Baza xatosi");
      else setError(r.error ?? "Yaratib bo'lmadi");
      return;
    }
    setCreated({ login: r.account.login, password: r.password, fullName: r.account.fullName });
    setNotice(r.roleWarn ?? "✅ Hisob yaratildi — login va parolni nusxa ko'chirib yuboring.");
    setFName("");
    setFEmLogin("");
    setFEmPassword("");
    await loadAccounts();
  };

  const doRotate = async (id: number) => {
    setBusy(true);
    setError("");
    const r = await api<{ ok: boolean; password?: string; error?: string }>(
      "/api/owner/accounts",
      { action: "rotate", id },
      "POST",
    );
    setBusy(false);
    const acc = accounts.find((a) => a.id === id);
    if (!r.ok || !r.password) {
      setError(r.error ?? "Yangilab bo'lmadi");
      return;
    }
    setCreated({ login: acc?.login ?? "", password: r.password, fullName: acc?.fullName ?? null });
    setNotice("🔁 Yangi parol yaratildi. Eskisi endi ishlamaydi.");
    await loadAccounts();
  };

  const doRevoke = async (id: number) => {
    if (!window.confirm("Bu hisobni bekor qilaylikmi? Uning kirishi darhol to'xtaydi.")) return;
    setBusy(true);
    setError("");
    const r = await api<{ ok: boolean; error?: string }>("/api/owner/accounts", { action: "revoke", id }, "POST");
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "Bekor qilib bo'lmadi");
      return;
    }
    setNotice("🗑 Hisob bekor qilindi");
    await loadAccounts();
  };

  const doLogout = async () => {
    await fetch("/api/owner/login", { method: "DELETE" });
    setAuthed(false);
    setAccounts([]);
  };

  const verifyEmaktab = async () => {
    if (!fEmLogin.trim() || !fEmPassword) {
      setVerifyMsg("Avval eMaktab login va parolini yozing");
      return;
    }
    setVerifyBusy(true);
    setVerifyMsg("");
    const r = await api<{
      ok: boolean;
      role?: string;
      fullName?: string;
      error?: string;
      needs2fa?: boolean;
      botUrl?: string;
    }>("/api/owner/accounts", {
      action: "verify-emaktab",
      emaktabLogin: fEmLogin.trim(),
      emaktabPassword: fEmPassword,
    }, "POST");
    setVerifyBusy(false);
    if (r.ok) {
      setVerifyMsg(`✅ eMaktabda tekshirildi · ${r.fullName ?? ""} · rol: ${ROLE_LABEL[r.role ?? ""] ?? r.role}`);
      return;
    }
    if (r.needs2fa) {
      setVerifyMsg(
        `⚠️ eMaktab hisobni tasdiqlashni so'rayapti. Rasmiy botga kirib telefon raqamini tasdiqlang: ${r.botUrl ?? "https://t.me/emaktab_auth_bot"} — keyin qayta tekshiring.`,
      );
      return;
    }
    setVerifyMsg(`❌ ${r.error ?? "Tekshirib bo'lmadi"}`);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("📋 Nusxa ko'chirildi");
    } catch {
      setNotice("⚠️ Nusxa ko'chirib bo'lmadi — qo'lda ko'chiring");
    }
  };

  // ------------------------------------------------------------------ UI

  if (authed === null) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-6">
        <div className={card}>
          <p className="text-center text-5xl">🔐</p>
          <p className="mt-4 text-center text-slate-500">Yuklanmoqda…</p>
        </div>
      </main>
    );
  }

  if (!authed) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 px-4 py-8">
        <div className="text-center">
          <p className="text-4xl">🔐</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">Ega paneli</h1>
          <p className="mt-1 text-sm text-slate-500">Maxfiy kirish — login, parol va tasdiqlash kodi</p>
        </div>

        {!configured && (
          <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-900">⚠️ Ega kirishi hali sozlanmagan</p>
            <p className="mt-1 text-xs text-amber-800">
              Vercel → loyiha → <b>Settings</b> → <b>Environment Variables</b> bo&apos;limiga quyidagilarni qo&apos;shing,
              so&apos;ng <b>Redeploy</b> qiling:
            </p>
            <ul className="mt-2 space-y-1 text-xs text-amber-900">
              <li>
                <code className="rounded bg-white px-1.5 py-0.5">SYS_LOGIN</code> — maxfiy login
              </li>
              <li>
                <code className="rounded bg-white px-1.5 py-0.5">SYS_PASS</code> — maxfiy parol
              </li>
              <li>
                <code className="rounded bg-white px-1.5 py-0.5">SYS_2FA</code> — tasdiqlash kodi
              </li>
            </ul>
            {missing.length > 0 && (
              <p className="mt-2 text-xs text-amber-800">
                Yetishmayapti: <b>{missing.join(", ")}</b>
              </p>
            )}
            <p className="mt-2 text-[11px] text-amber-700">
              Qiymatlarni o&apos;zingiz o&apos;ylab topasiz (kamida 12 belgi tavsiya etiladi). Ular faqat serverda
              saqlanadi — hech kimga yubormang.
            </p>
          </section>
        )}

        {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

        {diag && (
          <section className="rounded-2xl border border-slate-300 bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-800">🔍 Nima xato?</p>
            <div className="mt-2 space-y-1.5 text-xs">
              {(
                [
                  ["Login (SYS_LOGIN)", diag.loginOk, diag.envLengths.login, diag.givenLengths.login],
                  ["Parol (SYS_PASS)", diag.passOk, diag.envLengths.pass, diag.givenLengths.pass],
                  ["Kod (SYS_2FA)", diag.codeOk, diag.envLengths.code, diag.givenLengths.code],
                ] as const
              ).map(([label, okFlag, envLen, givenLen]) => (
                <p key={label} className="flex items-start justify-between gap-2">
                  <span className={okFlag ? "text-emerald-700" : "text-rose-700"}>
                    {okFlag ? "✅" : "❌"} {label}
                  </span>
                  <span className="shrink-0 text-right text-slate-500">
                    {envLen === 0 ? "serverda YO'Q" : `serverda ${envLen} · sizda ${givenLen}`}
                  </span>
                </p>
              ))}
            </div>
            {diag.hints.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600">
                {diag.hints.map((h) => (
                  <li key={h}>• {h}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[11px] text-slate-400">
              Xavfsizlik: qiymatlarning o&apos;zi hech qachon ko&apos;rsatilmaydi — faqat uzunlik.
            </p>
          </section>
        )}

        <section className={`${card} space-y-3`}>
          <input
            className={input}
            placeholder="Maxfiy login"
            autoCapitalize="none"
            autoCorrect="off"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
          />
          <input
            className={input}
            type="password"
            placeholder="Maxfiy parol"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <input
            className={input}
            placeholder="Tasdiqlash kodi (2FA)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && login && password && code && !busy) void doLogin();
            }}
          />
          <button
            className={`${btn} w-full bg-teal-700 py-3 text-base text-white`}
            disabled={busy || !login || !password || !code}
            onClick={() => void doLogin()}
          >
            {busy ? "⏳ Tekshirilmoqda…" : "🔓 Kirish"}
          </button>
        </section>
        <p className="text-center text-xs text-slate-400">
          Bu sahifa faqat ega uchun. Hech kimga havola yubormang.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-4 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Ega paneli</h1>
          <p className="text-xs text-slate-500">Login/parol generatsiyasi · hisoblar</p>
        </div>
        <button className={`${btn} border border-slate-200 text-slate-700`} onClick={() => void doLogout()}>
          🚪 Chiqish
        </button>
      </div>

      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p className="whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {dbErr && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">🗄 Baza tayyor emas</p>
          <p className="mt-1 text-xs text-amber-800">{dbErr}</p>
          <p className="mt-2 text-xs text-amber-800">
            <b>Bitta tugma yetarli:</b> quyidagi tugma bazadagi jadvallarni o&apos;zi yaratadi.
            Hech qanday maxfiy so&apos;z yozish shart emas — siz ega sifatida kirgansiz.
          </p>
          <button
            className={`${btn} mt-2 w-full bg-amber-600 text-white disabled:opacity-60`}
            disabled={fixing}
            onClick={() => void fixDb()}
          >
            {fixing ? "⏳ Tuzatilmoqda…" : "🔧 Bazani tuzatish"}
          </button>
          {dbFixMsg && (
            <p className="mt-2 whitespace-pre-line rounded-lg bg-white p-2 text-[11px] text-slate-700">
              {dbFixMsg}
            </p>
          )}
          <details className="mt-2">
            <summary className="cursor-pointer text-[11px] text-amber-700">
              Boshqa yo&apos;l: havola orqali (maxfiy so&apos;z bilan)
            </summary>
            <code className="mt-1 block break-all rounded-lg bg-white p-2 text-[11px] text-slate-700">
              /api/admin/migrate-schema?secret=TELEGRAM_WEBHOOK_SECRET
            </code>
            <p className="mt-1 text-[11px] text-amber-700">
              &lt;TELEGRAM_WEBHOOK_SECRET&gt; o&apos;rniga Vercel&apos;dagi haqiqiy qiymat.
              Bu yo&apos;l faqat Vercel → Settings → Environment Variables ni ko&apos;rish imkoni bo&apos;lsa kerak.
            </p>
          </details>
        </section>
      )}

      {created && (
        <section className={`${card} border-2 border-teal-600`}>
          <p className="font-semibold text-slate-900">🔑 Yangi kirish ma&apos;lumotlari</p>
          <p className="mt-1 text-xs text-slate-500">
            Parol faqat bir marta ko&apos;rinadi — hozir nusxa ko&apos;chirib, odamga yuboring.
          </p>
          <div className="mt-3 space-y-2 rounded-2xl bg-slate-50 p-3 text-sm">
            <p className="flex items-center justify-between gap-3">
              <span className="text-slate-500">👤 Ism</span>
              <span className="font-medium text-slate-800">{created.fullName || "—"}</span>
            </p>
            <p className="flex items-center justify-between gap-3">
              <span className="text-slate-500">🔐 Login</span>
              <code className="break-all text-right font-semibold text-slate-900">{created.login}</code>
            </p>
            <p className="flex items-center justify-between gap-3">
              <span className="text-slate-500">🔑 Parol</span>
              <code className="break-all text-right font-semibold text-slate-900">{created.password}</code>
            </p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              className={`${btn} bg-teal-700 text-white`}
              onClick={() =>
                void copy(
                  `eMaktab ilovasi — kirish\n\nIsm: ${created.fullName ?? ""}\nLogin: ${created.login}\nParol: ${created.password}\n\nHavola: https://e-maktab-azizbek-9ad4.vercel.app/app`,
                )
              }
            >
              📋 Nusxa
            </button>
            <button className={`${btn} border border-slate-200 text-slate-700`} onClick={() => setCreated(null)}>
              Yopish
            </button>
          </div>
        </section>
      )}

      {/* Yangi hisob */}
      <section className={card}>
        <p className="font-semibold text-slate-900">➕ Yangi hisob yaratish</p>
        <p className="mt-1 text-xs text-slate-500">
          Login va parol <b>serverda</b> avtomatik yaratiladi. Odam shu juftlik bilan ilovaga kiradi va faqat 2 ta
          tugmani ko&apos;radi.
        </p>
        <div className="mt-3 space-y-2.5">
          <input
            className={input}
            placeholder="Ism-familiya (masalan: Aliyev Aziz)"
            value={fName}
            onChange={(e) => setFName(e.target.value)}
            disabled={busy}
          />
          <select className={input} value={fRole} onChange={(e) => setFRole(e.target.value)} disabled={busy}>
            <option value="teacher">O&apos;qituvchi 📖</option>
            <option value="student">O&apos;quvchi 🎒</option>
            <option value="parent">Ota-ona 👪</option>
          </select>

          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-600">
              eMaktab hisobi (ixtiyoriy) — kiritilsa odam hech narsa yozmaydi
            </p>
            <input
              className={`${input} mt-2 text-sm`}
              placeholder="eMaktab login"
              autoCapitalize="none"
              value={fEmLogin}
              onChange={(e) => setFEmLogin(e.target.value)}
              disabled={busy || verifyBusy}
            />
            <input
              className={`${input} mt-2 text-sm`}
              type="password"
              placeholder="eMaktab parol"
              value={fEmPassword}
              onChange={(e) => setFEmPassword(e.target.value)}
              disabled={busy || verifyBusy}
            />
            <button
              className={`${btn} mt-2 w-full border border-teal-600 text-teal-700`}
              disabled={busy || verifyBusy || !fEmLogin || !fEmPassword}
              onClick={() => void verifyEmaktab()}
            >
              {verifyBusy ? "⏳ Tekshirilmoqda…" : "🔎 eMaktabda tekshirish"}
            </button>
            {verifyMsg && <p className="mt-2 text-xs text-slate-700">{verifyMsg}</p>}
          </div>

          <button
            className={`${btn} w-full bg-teal-700 py-3 text-base text-white`}
            disabled={busy || !fName.trim()}
            onClick={() => void doCreate()}
          >
            {busy ? "⏳ Yaratilmoqda…" : "🔑 Login va parol yaratish"}
          </button>
        </div>
      </section>

      {/* Ro'yxat */}
      <section className={card}>
        <div className="flex items-center justify-between">
          <p className="font-semibold text-slate-900">👥 Hisoblar — {accounts.length} ta</p>
          <button
            className={`${btn} border border-slate-200 text-slate-700`}
            disabled={busy}
            onClick={() => void loadAccounts()}
          >
            🔄
          </button>
        </div>

        {accounts.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Hozircha hisob yo&apos;q.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {accounts.map((a) => (
              <div key={a.id} className="rounded-2xl border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{a.fullName || "—"}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      🔐 <code>{a.login}</code> · {ROLE_LABEL[a.role] ?? a.role}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      eMaktab: {a.hasEmaktab ? <span className="text-emerald-700">✅ {a.emaktabLogin}</span> : "❌ yo'q"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Oxirgi kirish: {fmtDate(a.lastLoginAt)}</p>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    className={`${btn} border border-teal-600 text-teal-700`}
                    disabled={busy}
                    onClick={() => void doRotate(a.id)}
                  >
                    🔁 Yangi parol
                  </button>
                  <button
                    className={`${btn} border border-rose-200 text-rose-700`}
                    disabled={busy}
                    onClick={() => void doRevoke(a.id)}
                  >
                    🗑 Bekor qilish
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="text-center text-xs text-slate-400">
        Parollar AES-256-GCM bilan shifrlanadi · hech qachon ochiq saqlanmaydi
      </p>
    </main>
  );
}
