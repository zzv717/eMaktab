// 📋 ODDIY RO'YXAT PANELI — ega yaratgan hisob uchun.
//
// Egasi talab qilgan sodda oqim:
//   1) 2 ta bo'lim: 🎒 O'quvchilar va 👪 Ota-onalar
//   2) Har birida:
//        ➕ Yangi login/parol qo'shish  (tekshiriladi va saqlanadi)
//        ✅ Hammasini faollashtirish    (saqlangan loginlar bilan navbatma-navbat kiradi)
//        Natija: "24 tadan 21 tasi kirdi" + kirmaganlar sababi
//        ✏️ Tahrirlash — yangi login/parol bilan DARHOL qayta tekshiriladi
//
// eMaktab o'qituvchi sessiyasi KERAK EMAS — ro'yxat butunlay o'zimizning.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import {
  KIND_FROM,
  KIND_LABEL,
  reasonLabel,
  type ActivationOutcome,
  type MemberKind,
} from "@/lib/activation-utils";

const card = "rounded-3xl bg-white p-5 shadow-[0_12px_36px_rgba(15,23,42,0.08)]";
const btn = "rounded-2xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50";
const input =
  "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

type Entry = {
  id: number;
  kind: MemberKind;
  fullName: string | null;
  login: string | null;
  hasPassword: boolean;
  activatedAt: string | null;
  lastCheckAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
};

type RosterResponse = {
  ok: boolean;
  error?: string;
  students?: Entry[];
  parents?: Entry[];
  total?: number;
  ready?: number;
  db?: boolean;
};

function statusChip(e: Entry) {
  if (!e.hasPassword) return { text: "❌ login/parol yo'q", cls: "bg-slate-100 text-slate-600" };
  if (e.lastStatus === "ok") return { text: "✅ kirdi", cls: "bg-emerald-50 text-emerald-700" };
  if (e.lastStatus === "invalid") return { text: "⚠️ login/parol xato", cls: "bg-rose-50 text-rose-700" };
  if (e.lastStatus === "captcha") return { text: "⏳ captcha", cls: "bg-amber-50 text-amber-800" };
  if (e.lastStatus === "2fa") return { text: "🔐 2FA kerak", cls: "bg-amber-50 text-amber-800" };
  if (e.lastStatus === "error") return { text: "⚠️ ulanmadi", cls: "bg-amber-50 text-amber-800" };
  return { text: "— tekshirilmagan", cls: "bg-slate-100 text-slate-600" };
}

// ---------------------------------------------------------------------------
// ➕/✏️ Login/parol formasi
// ---------------------------------------------------------------------------

function EntryForm({
  kind,
  entry,
  onDone,
  onCancel,
}: {
  kind: MemberKind;
  entry: Entry | null;
  onDone: (message: string, warn: string | null) => void;
  onCancel: () => void;
}) {
  const [fullName, setFullName] = useState(entry?.fullName ?? "");
  const [login, setLogin] = useState(entry?.login ?? "");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = async () => {
    setBusy(true);
    setError("");
    const r = await api<{
      ok: boolean;
      error?: string;
      message?: string;
      roleWarn?: string | null;
      verified?: boolean;
    }>("/api/pwa/roster", {
      action: "save",
      kind,
      id: entry?.id ?? null,
      fullName: fullName.trim() || null,
      login: login.trim(),
      password,
    }, "POST");
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "Saqlab bo'lmadi");
      return;
    }
    setPassword("");
    // Tahrirdan keyin YANGI login/parol bilan qayta tekshirilgan (serverda).
    onDone(r.message ?? "✅ Saqlandi", r.roleWarn ?? null);
  };

  const remove = async () => {
    if (!entry) return;
    setBusy(true);
    setError("");
    const r = await api<{ ok: boolean; error?: string }>("/api/pwa/roster", {
      action: "delete",
      id: entry.id,
      kind,
    }, "POST");
    setBusy(false);
    setConfirmDelete(false);
    if (!r.ok) {
      setError(r.error ?? "O'chirib bo'lmadi");
      return;
    }
    onDone("🗑 O'chirildi", null);
  };

  return (
    <div className={card}>
      <p className="font-semibold text-slate-900">
        {entry ? "✏️ Login/parolni tahrirlash" : `➕ Yangi ${kind === "student" ? "o'quvchi" : "ota-ona"} login/paroli`}
      </p>
      <p className="mt-1 text-sm text-slate-500">
        {entry
          ? "Yangi login yoki parolni kiriting — saqlangach DARHOL yangi qiymat bilan eMaktabda tekshiriladi."
          : "Login va parol haqiqiy eMaktab bilan tekshiriladi. To'g'ri bo'lsa shifrlab saqlanadi."}
      </p>

      <label className="mt-3 block text-sm font-medium text-slate-700">
        F.I.Sh. <span className="text-slate-400">(ixtiyoriy)</span>
        <input
          className={`${input} mt-1`}
          placeholder="Masalan: Aliyev Aziz"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={busy}
        />
      </label>

      <label className="mt-3 block text-sm font-medium text-slate-700">
        Login
        <input
          className={`${input} mt-1`}
          placeholder="eMaktab login"
          autoCapitalize="none"
          autoCorrect="off"
          value={login}
          onChange={(e) => setLogin(e.target.value)}
          disabled={busy}
        />
      </label>

      <label className="mt-3 block text-sm font-medium text-slate-700">
        Parol
        <div className="mt-1 flex items-center gap-2">
          <input
            className={input}
            type={show ? "text" : "password"}
            placeholder={entry ? "Yangi parol (o'zgartirmasangiz — eskisi qoladi)" : "eMaktab parol"}
            autoCapitalize="none"
            autoCorrect="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
          <button
            type="button"
            className="shrink-0 rounded-xl border border-slate-200 px-3 py-3 text-sm"
            onClick={() => setShow((v) => !v)}
            disabled={busy}
            aria-label="Parolni ko'rsatish"
          >
            {show ? "🙈" : "👁"}
          </button>
        </div>
      </label>

      {error && <p className="mt-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div className="mt-4 space-y-2">
        <button
          className={`${btn} w-full bg-teal-700 text-white`}
          disabled={busy || !login.trim() || (!password && !entry)}
          onClick={() => void save()}
        >
          {busy ? "⏳ eMaktabda tekshirilmoqda…" : "💾 Saqlash va tekshirish"}
        </button>
        {entry && (
          <button
            className={`${btn} w-full border border-rose-200 text-rose-600`}
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            🗑 O&apos;chirish
          </button>
        )}
        <button className={`${btn} w-full border border-slate-200 text-slate-700`} disabled={busy} onClick={onCancel}>
          Bekor qilish
        </button>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 px-6">
          <div className="w-full max-w-xs rounded-3xl bg-white p-5 shadow-2xl">
            <p className="text-sm font-semibold text-slate-900">O&apos;chirasizmi?</p>
            <p className="mt-1 text-xs text-slate-500">
              Saqlangan login/parol ro&apos;yxatdan olib tashlanadi.
            </p>
            <div className="mt-4 space-y-2">
              <button className={`${btn} w-full bg-rose-600 text-white`} disabled={busy} onClick={() => void remove()}>
                🗑 Ha, o&apos;chirish
              </button>
              <button
                className={`${btn} w-full border border-slate-200 text-slate-700`}
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                Bekor qilish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hisobot
// ---------------------------------------------------------------------------

function ReportView({
  kind,
  total,
  outcomes,
  onEdit,
  onClose,
}: {
  kind: MemberKind;
  total: number;
  outcomes: ActivationOutcome[];
  onEdit: (o: ActivationOutcome) => void;
  onClose: () => void;
}) {
  const ok = outcomes.filter((o) => o.ok).length;
  const failed = outcomes.filter((o) => !o.ok);

  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            {KIND_LABEL[kind]} · natija
          </p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {total} tadan {ok} tasi kirdi
          </p>
        </div>
        <button className="text-slate-400" onClick={onClose} aria-label="Yopish">
          ✕
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-emerald-50 p-3 text-center">
          <p className="text-2xl font-bold text-emerald-700">{ok}</p>
          <p className="text-xs text-emerald-700">kirdi ✅</p>
        </div>
        <div className="rounded-2xl bg-rose-50 p-3 text-center">
          <p className="text-2xl font-bold text-rose-700">{failed.length}</p>
          <p className="text-xs text-rose-700">kirmadi</p>
        </div>
      </div>

      {failed.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800">
          ✅ Hammasi kirdi — hech qanday xato yo&apos;q.
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Kirmaganlar ({failed.length})
          </p>
          {failed.map((o) => (
            <div key={o.memberId} className="rounded-2xl border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800">{o.fullName}</p>
                  <p className="truncate text-xs text-slate-500">
                    🔑 {o.login ?? "login yo'q"} · {reasonLabel(o.reason)}
                  </p>
                  {o.message && <p className="mt-1 text-[11px] text-slate-400">{o.message}</p>}
                </div>
                <button
                  className="shrink-0 rounded-xl border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-700"
                  onClick={() => onEdit(o)}
                >
                  ✏️ Tahrirlash
                </button>
              </div>
            </div>
          ))}
          <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-xs text-amber-800">
            ✏️ Tahrirlashda yangi login yoki parolni kiriting — saqlangach <b>darhol</b> yangi qiymat bilan
            qayta tekshiriladi.
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Asosiy panel
// ---------------------------------------------------------------------------

export default function ActivationPanel() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [kind, setKind] = useState<MemberKind | null>(null);
  const [form, setForm] = useState<{ entry: Entry | null } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  // ✅ Hammasini faollashtirish
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [report, setReport] = useState<{ kind: MemberKind; total: number; outcomes: ActivationOutcome[] } | null>(
    null,
  );
  const cancelRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const r = await api<RosterResponse>("/api/pwa/roster");
    setLoading(false);
    if (!r.ok) {
      setError(r.error ?? "Ro'yxatni yuklab bo'lmadi");
      return;
    }
    setEntries([...(r.students ?? []), ...(r.parents ?? [])]);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const listFor = (k: MemberKind): Entry[] => (entries ?? []).filter((e) => e.kind === k);

  /** ✅ Hammasini faollashtirish — bo'laklab, navbatma-navbat. */
  const runAll = async (k: MemberKind) => {
    const all = listFor(k).filter((e) => e.hasPassword);
    if (all.length === 0) {
      setError("Avval kamida bitta login/parol qo'shing");
      return;
    }
    cancelRef.current = false;
    setRunning(true);
    setReport(null);
    setNotice("");
    setError("");

    let ids = all.map((e) => e.id);
    const total = ids.length;
    const collected: ActivationOutcome[] = [];
    let guard = 0;

    while (ids.length > 0 && guard < 300) {
      guard++;
      if (cancelRef.current) break;
      setProgress(`⏳ ${KIND_FROM[k]} tekshirilmoqda… ${collected.length}/${total}`);
      const r = await api<{
        ok: boolean;
        error?: string;
        outcomes?: ActivationOutcome[];
        remainingIds?: number[];
      }>("/api/pwa/roster", { action: "run", kind: k, ids }, "POST");

      if (!r.ok) {
        setError(r.error ?? "Jarayon to'xtadi");
        break;
      }
      const got = r.outcomes ?? [];
      collected.push(...got);
      setProgress(`⏳ ${collected.length}/${total} tekshirildi`);
      const remaining = r.remainingIds ?? [];
      if (got.length === 0 && remaining.length === ids.length) {
        setError("eMaktab sekin javob bermoqda — birozdan so'ng qayta urinib ko'ring");
        break;
      }
      ids = remaining;
    }

    setRunning(false);
    setProgress("");
    setReport({ kind: k, total, outcomes: collected });
    void load();
  };

  const onSaved = (message: string, warn: string | null) => {
    setForm(null);
    setNotice(warn ? `${message}\n${warn}` : message);
    void load();
  };

  const openEdit = (k: MemberKind, o: ActivationOutcome) => {
    // Hisobotdan tahrirlash: aynan o'sha yozuvni topamiz.
    const entry = (entries ?? []).find((e) => e.id === o.accountId) ?? null;
    setReport(null);
    setKind(k);
    setForm({ entry });
    setError("");
    setNotice("");
  };

  // -------- Noto'g'ri kirish (ega hisobi emas) --------
  if (entries === null && error) {
    return (
      <div className={card}>
        <p className="font-semibold text-slate-900">📋 Ro&apos;yxat</p>
        <p className="mt-1 text-sm text-rose-700">{error}</p>
        <button className={`${btn} mt-3 w-full border border-slate-200 text-slate-700`} onClick={() => void load()}>
          🔄 Qayta urinish
        </button>
      </div>
    );
  }

  // -------- Forma ochiq --------
  if (form && kind) {
    return (
      <div>
        {notice && (
          <p className="mb-3 whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>
        )}
        <EntryForm kind={kind} entry={form.entry} onDone={onSaved} onCancel={() => setForm(null)} />
      </div>
    );
  }

  // -------- Hisobot ochiq --------
  if (report) {
    return (
      <div>
        <ReportView
          kind={report.kind}
          total={report.total}
          outcomes={report.outcomes}
          onEdit={(o) => openEdit(report.kind, o)}
          onClose={() => setReport(null)}
        />
        <button
          className={`${btn} mt-3 w-full border border-slate-200 text-slate-700`}
          onClick={() => setReport(null)}
        >
          ⬅️ Ro&apos;yxatga qaytish
        </button>
      </div>
    );
  }

  // -------- 2 ta bo'lim --------
  if (!kind) {
    const sCount = listFor("student").length;
    const pCount = listFor("parent").length;
    return (
      <div>
        {notice && (
          <p className="mb-3 whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>
        )}
        {error && <p className="mb-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

        <div className={`${card} mb-3`}>
          <p className="font-semibold text-slate-900">✅ Faollashtirish</p>
          <p className="mt-1 text-sm text-slate-500">
            Har bir bo&apos;limda login/parollarni saqlang va bir tugma bilan hammasini eMaktabga kiritib
            chiqing. Parollar <b>shifrlab saqlanadi</b> va hech qachon ko&apos;rsatilmaydi.
          </p>
          {entries && (
            <p className="mt-2 rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">
              🎒 O&apos;quvchilar: <b>{sCount}</b> ta · 👪 Ota-onalar: <b>{pCount}</b> ta
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          {(["student", "parent"] as MemberKind[]).map((k) => (
            <button
              key={k}
              className={`${card} flex w-full items-center justify-between text-left`}
              onClick={() => {
                setKind(k);
                setNotice("");
                setError("");
              }}
            >
              <span>
                <span className="block font-semibold text-slate-900">
                  {k === "student" ? "🎒 O'quvchilarni faollashtirish" : "👪 Ota-onalarni faollashtirish"}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {listFor(k).length} ta yozuv · ➕ qo&apos;shish · ✅ hammasini tekshirish
                </span>
              </span>
              <span className="text-slate-300">›</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // -------- Bo'lim ochiq --------
  const list = listFor(kind);
  const readyCount = list.filter((e) => e.hasPassword).length;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
          onClick={() => {
            setKind(null);
            setNotice("");
            setError("");
          }}
        >
          ⬅️ Orqaga
        </button>
        <p className="text-sm font-semibold text-slate-900">
          {kind === "student" ? "🎒 O'quvchilar" : "👪 Ota-onalar"}
        </p>
        <div className="w-[72px]" />
      </div>

      {notice && (
        <p className="mb-3 whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>
      )}
      {error && <p className="mb-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div className={`${card} mb-3`}>
        <p className="text-sm text-slate-600">
          Jami: <b>{list.length}</b> ta · Login/paroli bor: <b>{readyCount}</b> ta
        </p>
      </div>

      <div className="space-y-2">
        <button
          className={`${btn} w-full bg-teal-700 text-white`}
          disabled={running}
          onClick={() => {
            setForm({ entry: null });
            setNotice("");
            setError("");
          }}
        >
          ➕ Yangi login/parol qo&apos;shish
        </button>

        <button
          className={`${btn} w-full border border-teal-600 text-teal-700`}
          disabled={running || readyCount === 0}
          onClick={() => void runAll(kind)}
        >
          {running ? "⏳ Tekshirilmoqda…" : `✅ Hammasini faollashtirish (${readyCount})`}
        </button>

        {running && (
          <div className="flex items-center gap-3 rounded-2xl bg-teal-50 p-3">
            <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-teal-200 border-t-teal-700" />
            <p className="text-sm text-teal-800">{progress || "Boshlanmoqda…"}</p>
          </div>
        )}
      </div>

      {/* Ro'yxat */}
      <div className="mt-4 space-y-2">
        {loading && list.length === 0 && (
          <p className="rounded-2xl bg-slate-50 p-4 text-center text-sm text-slate-500">⏳ Yuklanmoqda…</p>
        )}
        {!loading && list.length === 0 && (
          <div className={`${card} text-center`}>
            <p className="text-sm text-slate-500">
              Hali yozuv yo&apos;q. «➕ Yangi login/parol qo&apos;shish» bilan boshlang.
            </p>
          </div>
        )}
        {list.map((e) => {
          const chip = statusChip(e);
          return (
            <div key={e.id} className={card}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{e.fullName || "—"}</p>
                  <p className="truncate text-xs text-slate-500">🔑 {e.login ?? "login yo'q"}</p>
                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] ${chip.cls}`}>
                    {chip.text}
                  </span>
                  {!e.hasPassword && e.lastError && (
                    <p className="mt-1 text-[11px] text-slate-400">{e.lastError}</p>
                  )}
                </div>
                <button
                  className="shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  onClick={() => {
                    setForm({ entry: e });
                    setNotice("");
                    setError("");
                  }}
                >
                  ✏️ Tahrirlash
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
