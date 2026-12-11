// 📱 PWA — ✅ Faollashtirish bo'limi (o'qituvchi / sinf rahbari uchun)
//
// Ikki tugma: "🎒 O&apos;quvchilarni faollashtirish" va "👪 Ota-onalarni faollashtirish" —
// ikkalasi ham xuddi shu ish oqimini ochadi (faqat a'zo turi farq qiladi):
//   1) ➕ Yangi login/parol qo&apos;shish  — haqiqiy eMaktab bilan tekshiriladi,
//      muvaffaqiyatli bo'lsa shifrlab saqlanadi (parol ekranda hech qachon ko'rsatilmaydi).
//   2) ✅ Barchasini faollashtirish — saqlangan login/parollar bilan navbatma-navbat
//      eMaktabga kirib chiqadi va oxirida hisobot beradi:
//      "24 ta o'quvchidan 21 tasi kirdi · 3 tasida login yoki parol xato".
//      Xatolar ustiga bosilsa — login (parol yashirin) + tahrirlash (✏️).
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { openTelegramBot } from "@/lib/telegram-link";
import {
  PASSWORD_MASK,
  activationSummary,
  reasonLabel,
  summaryNotes,
  KIND_LABEL,
  type ActivateClass,
  type ActivateMember,
  type ActivateSaved,
  type ActivationOutcome,
  type ActivationSummary,
  type MemberKind,
} from "@/lib/activation-utils";

const card = "rounded-3xl bg-white p-5 shadow-[0_12px_36px_rgba(15,23,42,0.08)]";
const chip = "rounded-full px-3 py-1.5 text-sm font-medium transition";
const btn = "rounded-2xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50";
const input =
  "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

type Roster = {
  classId: string;
  className: string;
  isClassTeacher: boolean;
  students: ActivateMember[];
  parents: ActivateMember[];
  unmatchedStudents: ActivateSaved[];
  unmatchedParents: ActivateSaved[];
  credentialCount: number;
};

type RosterResponse = {
  ok: boolean;
  error?: string;
  auth?: boolean;
  classes?: ActivateClass[];
  roster?: Roster | null;
};

type Target = { memberId: string; fullName: string; accountId: number | null };

function maskLogin(login: string | null): string {
  return login || "—";
}

/** Kichik spinner (jarayon davomida). */
function Spin({ label }: { label: string }) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl bg-teal-50 p-3">
      <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-teal-200 border-t-teal-700" />
      <p className="text-sm text-teal-800">{label}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hisobot
// ---------------------------------------------------------------------------

function ReportView({
  kind,
  summary,
  outcomes,
  onEdit,
  onClose,
}: {
  kind: MemberKind;
  summary: ActivationSummary;
  outcomes: ActivationOutcome[];
  onEdit: (o: ActivationOutcome) => void;
  onClose: () => void;
}) {
  const failed = outcomes.filter((o) => !o.ok);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            {KIND_LABEL[kind]} · hisobot
          </p>
          <p className="mt-1 text-base font-bold text-slate-900">{summary.headline}</p>
        </div>
        <button className="text-slate-400" onClick={onClose} aria-label="Yopish">
          ✕
        </button>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-emerald-50 p-3 text-center">
          <p className="text-xl font-bold text-emerald-700">{summary.ok}</p>
          <p className="text-xs text-emerald-700">kirdi ✅</p>
        </div>
        <div className="rounded-2xl bg-rose-50 p-3 text-center">
          <p className="text-xl font-bold text-rose-700">{summary.invalid}</p>
          <p className="text-xs text-rose-700">login/parol xato</p>
        </div>
        <div className="rounded-2xl bg-slate-100 p-3 text-center">
          <p className="text-xl font-bold text-slate-700">{summary.total}</p>
          <p className="text-xs text-slate-600">jami {kind === "student" ? "o'quvchi" : "ota-ona"}</p>
        </div>
      </div>

      {summaryNotes(summary).length > 0 && (
        <ul className="mt-3 space-y-1 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
          {summaryNotes(summary).map((n) => (
            <li key={n}>• {n}</li>
          ))}
        </ul>
      )}

      {failed.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-slate-800">❌ Kira olmaganlar — ustiga bosing:</p>
          <div className="mt-2 space-y-2">
            {failed.map((o) => {
              const open = openId === o.memberId;
              return (
                <div key={o.memberId} className="overflow-hidden rounded-2xl border border-slate-200">
                  <button
                    onClick={() => setOpenId(open ? null : o.memberId)}
                    className="flex w-full items-center justify-between gap-2 bg-slate-50 px-3 py-2.5 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-800">{o.fullName}</span>
                      <span className="block text-xs text-rose-600">{reasonLabel(o.reason)}</span>
                    </span>
                    <span className="text-slate-400">{open ? "▾" : "▸"}</span>
                  </button>
                  {open && (
                    <div className="space-y-2 bg-white px-3 py-3">
                      <div className="space-y-1 text-sm">
                        <p className="flex justify-between gap-3">
                          <span className="text-slate-500">Login</span>
                          <code className="break-all text-right font-medium text-slate-800">
                            {maskLogin(o.login)}
                          </code>
                        </p>
                        <p className="flex justify-between gap-3">
                          <span className="text-slate-500">Parol</span>
                          <span className="tracking-widest text-slate-800">{PASSWORD_MASK}</span>
                        </p>
                        {o.message && <p className="pt-1 text-xs text-rose-600">⚠️ {o.message}</p>}
                      </div>
                      {o.reason === "2fa" && (
                        <>
                          <button
                            className={`${btn} w-full bg-slate-900 text-white`}
                            onClick={() => openTelegramBot(o.botUrl)}
                          >
                            🤖 Telegram&apos;ni ochish — @emaktab_auth_bot
                          </button>
                          <a
                            className="block break-all pt-1 text-center text-[11px] text-teal-700 underline"
                            href={o.botUrl ?? "https://t.me/emaktab_auth_bot"}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {o.botUrl ?? "https://t.me/emaktab_auth_bot"}
                          </a>
                        </>
                      )}
                      <button
                        className={`${btn} w-full bg-teal-700 text-white`}
                        onClick={() => onEdit(o)}
                      >
                        ✏️ Login/parolni tahrirlash
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <button className={`${btn} mt-4 w-full border border-slate-200 text-slate-700`} onClick={onClose}>
        Yopish
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Login/parol formasi (yangi qo'shish yoki tahrirlash)
// ---------------------------------------------------------------------------

type MemberForm = {
  accountId: number | null;
  memberId: string | null;
  fullName: string;
  login: string;
};

function CredentialsForm({
  kind,
  form,
  memberOptions,
  onDone,
  onCancel,
}: {
  kind: MemberKind;
  form: MemberForm;
  memberOptions: Array<{ memberId: string; fullName: string }>;
  onDone: (message: string, warn: string | null) => void;
  onCancel: () => void;
}) {
  const [login, setLogin] = useState(form.login);
  const [password, setPassword] = useState("");
  const [memberId, setMemberId] = useState<string>(form.memberId ?? "");
  const [fullName, setFullName] = useState(form.fullName);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [roleWarn, setRoleWarn] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const remove = async () => {
    if (!form.accountId) return;
    setBusy(true);
    setError("");
    const r = await api<{ ok: boolean; error?: string }>(
      "/api/pwa/activate/member",
      { action: "delete", id: form.accountId, kind },
      "POST",
    );
    setBusy(false);
    setConfirmDelete(false);
    if (!r.ok) {
      setError(r.error ?? "O'chirib bo'lmadi");
      return;
    }
    onDone("🗑 Login/parol o'chirildi", null);
  };

  const save = async () => {
    setBusy(true);
    setError("");
    setRoleWarn(null);
    const picked = memberOptions.find((m) => m.memberId === memberId);
    const r = await api<{ ok: boolean; error?: string; message?: string; roleWarn?: string | null }>(
      "/api/pwa/activate/member",
      {
        action: "save",
        kind,
        memberId: memberId || null,
        accountId: form.accountId,
        fullName: picked?.fullName ?? fullName,
        login: login.trim(),
        password,
      },
      "POST",
    );
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "Saqlab bo'lmadi");
      return;
    }
    setPassword("");
    onDone(r.message ?? "✅ Muvaffaqiyatli qo'shildi", r.roleWarn ?? null);
  };

  return (
    <div className={card}>
      <p className="font-semibold text-slate-900">
        {form.accountId ? "✏️ Login/parolni tahrirlash" : `➕ Yangi ${kind === "student" ? "o'quvchi" : "ota-ona"} login/paroli`}
      </p>
      <p className="mt-1 text-sm text-slate-500">
        {form.accountId
          ? "Yangi login/parolni kiriting — haqiqiy eMaktabda tekshirilib, saqlanadi."
          : "Login va parol haqiqiy eMaktab bilan tekshiriladi. To'g'ri bo'lsa shifrlab saqlanadi."}
      </p>

      {!form.accountId && (
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Kim uchun?
          <select className={`${input} mt-1`} value={memberId} onChange={(e) => setMemberId(e.target.value)} disabled={busy}>
            <option value="">— Ro&apos;yxatdan tanlang (yoki pastda ism yozing) —</option>
            {memberOptions.map((m) => (
              <option key={m.memberId} value={m.memberId}>
                {m.fullName}
              </option>
            ))}
          </select>
        </label>
      )}

      {(!form.accountId && !memberId) && (
        <input
          className={`${input} mt-2`}
          placeholder="F.I.Sh. (ro'yxatdan tanlamasangiz)"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={busy}
        />
      )}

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
            placeholder="eMaktab parol"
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
      {roleWarn && <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">{roleWarn}</p>}

      <div className="mt-4 space-y-2">
        <button
          className={`${btn} w-full bg-teal-700 text-white`}
          disabled={busy || !login.trim() || !password}
          onClick={() => void save()}
        >
          {busy ? "⏳ eMaktabda tekshirilmoqda…" : "💾 Saqlash"}
        </button>
        {form.accountId && (
          <button
            className={`${btn} w-full border border-rose-200 text-rose-600`}
            disabled={busy}
            onClick={() => {
              setConfirmDelete(true);
            }}
          >
            🗑 Login/parolni o&apos;chirish
          </button>
        )}
        <button className={`${btn} w-full border border-slate-200 text-slate-700`} disabled={busy} onClick={onCancel}>
          Bekor qilish
        </button>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 px-6">
          <div className="w-full max-w-xs rounded-3xl bg-white p-5 shadow-2xl">
            <p className="text-sm font-semibold text-slate-900">Login/parolni o&apos;chirasizmi?</p>
            <p className="mt-1 text-xs text-slate-500">
              Saqlangan login/parol o&apos;chiriladi. Keyingi &quot;Barchasini faollashtirish&quot;da bu a&apos;zo
              &quot;login/parol yo&apos;q&quot; deb ko&apos;rsatiladi.
            </p>
            <div className="mt-4 space-y-2">
              <button
                className={`${btn} w-full bg-rose-600 text-white`}
                disabled={busy}
                onClick={() => void remove()}
              >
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
// Asosiy panel
// ---------------------------------------------------------------------------

export default function ActivationPanel() {
  const [classes, setClasses] = useState<ActivateClass[] | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [kind, setKind] = useState<MemberKind | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingList, setLoadingList] = useState(false);

  // Yangi/tahrirlash formasi
  const [form, setForm] = useState<MemberForm | null>(null);

  // Barchasini faollashtirish jarayoni
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [outcomes, setOutcomes] = useState<ActivationOutcome[]>([]);
  const [summary, setSummary] = useState<{ kind: MemberKind; data: ActivationSummary } | null>(null);
  const cancelRef = useRef(false);

  const loadRoster = useCallback(async (classId: string) => {
    setLoadingList(true);
    setError("");
    const qs = classId ? `?classId=${encodeURIComponent(classId)}` : "";
    const r = await api<RosterResponse>(`/api/pwa/activate/roster${qs}`);
    setLoadingList(false);
    if (!r.ok) {
      setError(r.error ?? "Ro'yxatni yuklab bo'lmadi");
      return;
    }
    setClasses(r.classes ?? []);
    setRoster(r.roster ?? null);
  }, []);

  useEffect(() => {
    // setState effekt ichida sinxron chaqirilmasin — keyingi tikda yuklaymiz.
    const t = setTimeout(() => void loadRoster(""), 0);
    return () => clearTimeout(t);
  }, [loadRoster]);

  const currentList = (k: MemberKind): ActivateMember[] =>
    roster ? (k === "student" ? roster.students : roster.parents) : [];
  const currentUnmatched = (k: MemberKind): ActivateSaved[] =>
    roster ? (k === "student" ? roster.unmatchedStudents : roster.unmatchedParents) : [];

  /**
   * eMaktab sinf sahifasidagi ochiq login/parollarni sinab, mos kelganlarini
   * avtomatik biriktiradi. Natija keyingi "Barchasini faollashtirish"da ishlatiladi.
   */
  const autoAttach = async (k: MemberKind) => {
    if (!roster) return;
    setBusy(true);
    setNotice("");
    setError("");
    setProgress("⏳ eMaktab sahifasidagi login/parollar tekshirilmoqda…");
    const r = await api<{ ok: boolean; error?: string; autoAttached?: ActivationOutcome[] }>(
      "/api/pwa/activate/run",
      { action: "auto-attach", kind: k, classId: roster.classId },
      "POST",
    );
    setBusy(false);
    setProgress("");
    if (!r.ok) {
      setError(r.error ?? "Avtomatik biriktirib bo'lmadi");
      return;
    }
    const got = r.autoAttached ?? [];
    const okCount = got.filter((o) => o.ok).length;
    setNotice(
      okCount > 0
        ? `✅ ${okCount} ta ${k === "student" ? "o'quvchi" : "ota-ona"} login/paroli avtomatik biriktirildi`
        : "eMaktab sahifasida mos ochiq login/parol topilmadi — «Yangi login/parol qo'shish» bilan qo'lda qo'shing",
    );
    void loadRoster(roster.classId);
  };

  /** Barchasini faollashtirish — bo'laklab, navbatma-navbat. */
  const runAll = async (k: MemberKind) => {
    if (!roster) return;
    cancelRef.current = false;
    setRunning(true);
    setSummary(null);
    setOutcomes([]);
    setNotice("");
    setError("");
    let targets: Target[] = currentList(k).map((m) => ({
      memberId: m.memberId,
      fullName: m.fullName,
      accountId: m.accountId,
    }));
    const total = targets.length;
    const collected: ActivationOutcome[] = [];
    let guard = 0;

    while (targets.length > 0 && guard < 200) {
      guard++;
      if (cancelRef.current) break;
      const left = targets.length;
      setProgress(`⏳ ${KIND_LABEL[k]} faollashtirilmoqda… ${total - left}/${total}`);
      const r = await api<{
        ok: boolean;
        error?: string;
        outcomes?: ActivationOutcome[];
        remaining?: Target[];
      }>("/api/pwa/activate/run", { action: "run", kind: k, classId: roster.classId, targets }, "POST");

      if (!r.ok) {
        setError(r.error ?? "Jarayon to'xtadi");
        break;
      }
      const got = r.outcomes ?? [];
      collected.push(...got);
      setOutcomes([...collected]);
      setProgress(`⏳ ${KIND_LABEL[k]} tekshirildi… ${collected.length}/${total}`);
      const remaining = r.remaining ?? [];
      // Himoya: hech narsa o'zgarmasa — cheksiz aylanmaymiz.
      if (got.length === 0 && remaining.length === targets.length) {
        setError("eMaktab sekin javob bermoqda — birozdan so'ng qayta urinib ko'ring");
        break;
      }
      targets = remaining;
    }

    setRunning(false);
    setProgress("");
    setSummary({ kind: k, data: activationSummary(k, total, collected) });
    void loadRoster(roster.classId);
  };

  /** Formadan saqlangach — ro'yxatni yangilaymiz va xabarni ko'rsatamiz. */
  const onSaved = (message: string, warn: string | null) => {
    setForm(null);
    setNotice(warn ? `${message}\n${warn}` : message);
    if (roster) void loadRoster(roster.classId);
  };

  const openNew = (k: MemberKind) => {
    setError("");
    setNotice("");
    setForm({ accountId: null, memberId: null, fullName: "", login: "" });
    setKind(k);
  };

  const openEdit = (k: MemberKind, m: ActivateMember) => {
    setError("");
    setNotice("");
    setForm({
      accountId: m.accountId,
      memberId: m.memberId,
      fullName: m.fullName,
      login: m.login ?? "",
    });
    setKind(k);
  };

  const openEditSaved = (k: MemberKind, s: ActivateSaved) => {
    setError("");
    setNotice("");
    setForm({
      accountId: s.id,
      memberId: s.memberId,
      fullName: s.fullName ?? "",
      login: s.login ?? "",
    });
    setKind(k);
  };

  // ---------------------------------------------------------------- UI

  if (error && classes === null) {
    return (
      <div className={card}>
        <p className="text-sm text-rose-700">{error}</p>
      </div>
    );
  }
  if (classes === null) {
    return <p className="p-6 text-center text-slate-400">⏳ Yuklanmoqda…</p>;
  }
  if (classes.length === 0) {
    return (
      <div className={card}>
        <p className="font-semibold text-slate-900">🏫 Sinf topilmadi</p>
        <p className="mt-2 text-sm text-slate-500">
          Faollashtirish sinf rahbari uchun. Sizga hozircha sinf biriktirilmagan.
        </p>
      </div>
    );
  }

  // Forma ochiq bo'lsa — faqat forma.
  if (form && kind) {
    return (
      <div>
        {notice && <p className="mb-3 whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
        <CredentialsForm
          kind={kind}
          form={form}
          memberOptions={currentList(kind).map((m) => ({ memberId: m.memberId, fullName: m.fullName }))}
          onDone={onSaved}
          onCancel={() => setForm(null)}
        />
      </div>
    );
  }

  // Hisobot ochiq bo'lsa.
  if (summary && kind) {
    return (
      <div>
        <ReportView
          kind={summary.kind}
          summary={summary.data}
          outcomes={outcomes}
          onEdit={(o) => {
            setSummary(null);
            setForm({
              accountId: o.accountId,
              memberId: o.memberId,
              fullName: o.fullName,
              login: o.login ?? "",
            });
            setKind(summary.kind);
          }}
          onClose={() => setSummary(null)}
        />
        <button className={`${btn} mt-3 w-full border border-slate-200 text-slate-700`} onClick={() => setSummary(null)}>
          ⬅️ Bo&apos;limga qaytish
        </button>
      </div>
    );
  }

  const classPick =
    classes.length > 1 ? (
      <div className="mb-3 flex flex-wrap gap-2">
        {classes.map((c) => (
          <button
            key={c.classId}
            className={`${chip} ${roster?.classId === c.classId ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-600"}`}
            disabled={loadingList}
            onClick={() => void loadRoster(c.classId)}
          >
            🏫 {c.className}
          </button>
        ))}
      </div>
    ) : null;

  // Bo'lim tanlanmagan — ikkita asosiy tugma.
  if (!kind) {
    return (
      <div>
        {classPick}
        {notice && <p className="mb-3 whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
        {error && <p className="mb-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

        <div className={`${card} mb-3`}>
          <p className="font-semibold text-slate-900">✅ Faollashtirish</p>
          <p className="mt-1 text-sm text-slate-500">
            Sinf a&apos;zolarining eMaktab login/parolini saqlang va barchasini bir tugma bilan tekshiring.
            Parollar <b>shifrlab saqlanadi</b> va hech qachon ko&apos;rsatilmaydi.
          </p>
          {roster && (
            <p className="mt-2 rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">
              🏫 <b>{roster.className}</b> · 🎒 O&apos;quvchilar: {roster.students.length} ta · 👪 Ota-onalar:{" "}
              {roster.parents.length} ta
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          <button className={`${card} flex w-full items-center justify-between text-left`} onClick={() => setKind("student")}>
            <span>
              <span className="block font-semibold text-slate-900">🎒 O&apos;quvchilarni faollashtirish</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Yangi login/parol qo&apos;shish · Barchasini faollashtirish
              </span>
            </span>
            <span className="text-slate-300">›</span>
          </button>
          <button className={`${card} flex w-full items-center justify-between text-left`} onClick={() => setKind("parent")}>
            <span>
              <span className="block font-semibold text-slate-900">👪 Ota-onalarni faollashtirish</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Yangi login/parol qo&apos;shish · Barchasini faollashtirish
              </span>
            </span>
            <span className="text-slate-300">›</span>
          </button>
        </div>
      </div>
    );
  }

  const list = currentList(kind);
  const unmatched = currentUnmatched(kind);
  const withLogin = list.filter((m) => m.hasPassword).length;
  // Hali login/paroli yo'q a'zolar bo'lsa va eMaktab sahifasida ochiq login/parollar bo'lsa —
  // avtomatik biriktirish taklif etiladi.
  const canAutoAttach = Boolean(roster && roster.credentialCount > 0 && withLogin < list.length);

  // Bo'lim ochiq — amallar.
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
          onClick={() => {
            setKind(null);
            setNotice("");
            setError("");
            setSummary(null);
          }}
        >
          ⬅️ Orqaga
        </button>
        <p className="text-sm font-semibold text-slate-900">
          {kind === "student" ? "🎒 O&apos;quvchilar" : "👪 Ota-onalar"}
        </p>
        <div className="w-[72px]" />
      </div>

      {classPick}
      {notice && <p className="mb-3 whitespace-pre-line rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {error && <p className="mb-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {roster && (
        <div className={`${card} mb-3`}>
          <p className="text-sm text-slate-600">
            🏫 <b>{roster.className}</b> · Jami: <b>{list.length}</b> ta · Login/paroli saqlangan:{" "}
            <b>{withLogin}</b> ta
          </p>
        </div>
      )}

      <div className="space-y-2">
        <button
          className={`${btn} w-full bg-teal-700 text-white`}
          disabled={running || loadingList}
          onClick={() => openNew(kind)}
        >
          ➕ Yangi login/parol qo&apos;shish
        </button>
        {canAutoAttach && (
          <button
            className={`${btn} w-full border border-teal-600 text-teal-700`}
            disabled={running || loadingList || busy}
            onClick={() => void autoAttach(kind)}
          >
            🔗 eMaktab sahifasidan avtomatik biriktirish
          </button>
        )}
        <button
          className={`${btn} w-full bg-emerald-600 text-white`}
          disabled={running || loadingList || list.length === 0}
          onClick={() => void runAll(kind)}
        >
          {running ? "⏳ Tekshirilmoqda…" : "✅ Barchasini faollashtirish"}
        </button>
      </div>
      {busy && !running && <Spin label={progress || "Tekshirilmoqda…"} />}

      {running && (
        <>
          <Spin label={progress || "Tekshirilmoqda…"} />
          <button
            className={`${btn} mt-2 w-full border border-slate-200 text-slate-600`}
            onClick={() => {
              cancelRef.current = true;
            }}
          >
            ⏹ To&apos;xtatish
          </button>
        </>
      )}

      {/* A'zolar ro'yxati + saqlangan loginlar (parol yashirin) */}
      <div className={`${card} mt-3`}>
        <p className="text-sm font-semibold text-slate-800">
          {kind === "student" ? "🎒 O&apos;quvchilar" : "👪 Ota-onalar"} ro&apos;yxati
        </p>
        <div className="mt-2 space-y-1.5">
          {list.length === 0 && <p className="text-sm text-slate-400">Ro&apos;yxat bo&apos;sh.</p>}
          {list.map((m) => {
            const outcome = outcomes.find((o) => o.memberId === m.memberId);
            return (
              <div key={m.memberId} className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-bold text-teal-800">
                  {m.fullName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-800">{m.fullName}</p>
                  <p className="truncate text-xs text-slate-500">
                    {m.hasPassword ? (
                      <>
                        🔐 {maskLogin(m.login)} · parol {PASSWORD_MASK}
                      </>
                    ) : (
                      "⚠️ login/parol yo'q"
                    )}
                    {outcome && (
                      <span className={outcome.ok ? " text-emerald-600" : " text-rose-600"}>
                        {" "}
                        · {outcome.ok ? "kirdi ✅" : reasonLabel(outcome.reason)}
                      </span>
                    )}
                  </p>
                </div>
                <button
                  className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                  disabled={running}
                  onClick={() => openEdit(kind, m)}
                  aria-label="Tahrirlash"
                >
                  ✏️
                </button>
              </div>
            );
          })}
        </div>

        {unmatched.length > 0 && (
          <>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Ro&apos;yxatga bog&apos;lanmagan saqlangan loginlar
            </p>
            <div className="mt-2 space-y-1.5">
              {unmatched.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-slate-800">{s.fullName || `#${s.id}`}</p>
                    <p className="truncate text-xs text-amber-700">
                      🔐 {maskLogin(s.login)} · parol {PASSWORD_MASK}
                    </p>
                  </div>
                  <button
                    className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                    onClick={() => openEditSaved(kind, s)}
                    aria-label="Tahrirlash"
                  >
                    ✏️
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
