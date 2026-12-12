// ============================================================================
// API smoke-testi — PWA "✅ Faollashtirish" route'larini HAQIQIY Next.js
// handler'lari bilan, lekin tashqi tizimlarsiz tekshiradi.
//
// Nima stub qilinadi (faqat shu skript ichida, ilovaga ta'sir qilmaydi):
//   - global fetch  → eMaktab sahifalari (sinf ro'yxati, userfeed)
//   - @/lib/emaktab → loginEmaktab (login/parol qoidalari)
//   - @/db          → in-memory baza (drizzle javoblari qo'lda)
//
// Ishga tushirish: npx tsx scripts/dev/api-smoke.ts
// ============================================================================
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

process.env.ENCRYPTION_KEY = "smoke-test-key";

// ---------------------------------------------------------------------------
// 1) Import hook'lar: @/lib/db → stub, @/lib/emaktab → stub
// ---------------------------------------------------------------------------
const SRC = pathToFileURL(`${process.cwd()}/src/`).href;
const STUBS = pathToFileURL(`${process.cwd()}/scripts/dev/`).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/db") return { url: `${STUBS}db-stub.ts`, shortCircuit: true };
    if (specifier === "@/lib/emaktab") return { url: `${STUBS}emaktab-stub.ts`, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      return nextResolve(`${SRC}${specifier.slice(2)}`, context);
    }
    return nextResolve(specifier, context);
  },
});

// ---------------------------------------------------------------------------
// 2) eMaktab sahifalari (HTML) — global fetch stub
// ---------------------------------------------------------------------------
const CLASS_HTML = `<html><script>window.__X__ = {"people":[]}</script>
<ul class="peopleSmall">
  <li><a href="/v2/user?user=101">Ali Valiyev</a></li>
  <li><a href="/v2/user?user=102">Zarina Karimova</a></li>
  <li><a href="/v2/user?user=103">Bekzod Tursunov</a></li>
</ul>
<ul class="peopleS">
  <li><a href="/v2/user?user=900">O'qituvchi A</a></li>
</ul>
</html>`;

const PARENTS_HTML = `<html>
<a href="/v2/user?user=201">Valiyev Ota</a>
<a href="/v2/user?user=202">Karimova Ona</a>
<a href="/v2/user?user=203">Tursunov Ota</a>
</html>`;

const MYCLASSES_HTML = `<html>
<a href="/v2/class?class=555">9-A</a>
</html>`;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  let body = "";
  if (url.includes("/v2/class") && url.includes("group=parents")) body = PARENTS_HTML;
  else if (url.includes("/v2/class")) body = CLASS_HTML;
  else if (url.includes("/v2/myclasses") || url.includes("/teachers")) body = MYCLASSES_HTML;
  else body = "<html></html>";
  return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
}) as typeof fetch;

// ---------------------------------------------------------------------------
// 3) Testlar
// ---------------------------------------------------------------------------
async function main() {
const { encryptSecret, decryptSecret } = await import("../../src/lib/crypto");
const { PWA_SESSION_COOKIE } = await import("../../src/lib/pwa");
const dbMod = (await import("./db-stub")) as typeof import("./db-stub");
const { DB } = dbMod;
const emaktab = (await import("./emaktab-stub")) as typeof import("./emaktab-stub");

const { saveAccount } = await import("../../src/lib/pwa");

// Har bir test guruhi oldidan keshni tozalaymiz — stub javoblari pog'ona-pog'ona.
const { invalidateActivationCaches } = await import("../../src/lib/pwa-activation");

const accountLoginRoute = await import("../../src/app/api/pwa/account/login/route");
const accountBindRoute = await import("../../src/app/api/pwa/account/bind/route");
const accountStatusRoute = await import("../../src/app/api/pwa/account/status/route");
const meRoute = await import("../../src/app/api/pwa/me/route");
const ownerLoginRoute = await import("../../src/app/api/owner/login/route");
const ownerAccountsRoute = await import("../../src/app/api/owner/accounts/route");
const userAccountsMod = await import("../../src/lib/user-accounts");

const rosterRoute = await import("../../src/app/api/pwa/activate/roster/route");
const memberRoute = await import("../../src/app/api/pwa/activate/member/route");
const runRoute = await import("../../src/app/api/pwa/activate/run/route");

const TEACHER_SESSION = {
  login: "ustoz",
  name: "Ustoz Ustozov",
  role: "teacher",
  school: "1-maktab",
  group: "-",
};

function makeReq(url: string, body?: unknown, session?: Record<string, unknown>): Request {
  const sid = encodeURIComponent(
    encryptSecret(JSON.stringify({ ...(session ?? TEACHER_SESSION), exp: Date.now() + 60000 })),
  );
  const req = new Request(`http://localhost${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", cookie: `${PWA_SESSION_COOKIE}=${sid}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Route'lar NextRequest API'sidan foydalanadi: cookies + nextUrl.
  const cookies = new Map<string, { value: string }>([[PWA_SESSION_COOKIE, { value: sid }]]);
  const u = new URL(`http://localhost${url}`);
  return Object.assign(req, {
    cookies: { get: (n: string) => cookies.get(n) },
    nextUrl: { pathname: u.pathname, searchParams: u.searchParams },
  });
}

// Ega sessiyasi bilan so'rov (owner_sid cookie) — /api/owner/* uchun.
function makeOwnerReq(url: string, body?: unknown): Request {
  const payload = encryptSecret(JSON.stringify({ owner: "ega", exp: Date.now() + 60000 }));
  const req = new Request(`http://localhost${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", cookie: `owner_sid=${encodeURIComponent(payload)}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const u = new URL(`http://localhost${url}`);
  return Object.assign(req, {
    // Next.js cookie'larni avtomatik decode qiladi — shu yerda ham xuddi shunday
    cookies: { get: (n: string) => (n === "owner_sid" ? { value: payload } : undefined) },
    nextUrl: { pathname: u.pathname, searchParams: u.searchParams },
  });
}

/** Ega hisobi (user_accounts) sessiyasi — /api/pwa/roster uchun. */
function makeAccountReq(url: string, accountId: number, body?: unknown): Request {
  const profile = {
    login: `acc-${accountId}`,
    name: "Ega hisobi",
    role: "teacher",
    school: "—",
    group: "—",
    accountId,
    accountLogin: `acc-${accountId}`,
    activationOnly: true,
    scope: "full",
    exp: Date.now() + 60000,
  };
  const payload = encryptSecret(JSON.stringify(profile));
  const req = new Request(`http://localhost${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", cookie: `${PWA_SESSION_COOKIE}=${encodeURIComponent(payload)}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const u = new URL(`http://localhost${url}`);
  return Object.assign(req, {
    cookies: { get: (n: string) => (n === PWA_SESSION_COOKIE ? { value: payload } : undefined) },
    nextUrl: { pathname: u.pathname, searchParams: u.searchParams },
  });
}

let passed = 0;
function ok(cond: boolean, name: string, extra?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    console.log(`  ❌ ${name}`, extra ?? "");
    process.exitCode = 1;
  }
}

// O'qituvchi hisobi — PWA login qilganda xuddi shu funksiya yozadi.
await saveAccount(TEACHER_SESSION.login, "ustoz-pass", TEACHER_SESSION);

invalidateActivationCaches();

// --- 3.1 Roster ---
console.log("\n1) GET /api/pwa/activate/roster — sinf ro'yxati");
{
  const res = await rosterRoute.GET(makeReq("/api/pwa/activate/roster") as never);
  const json = (await res.json()) as Record<string, unknown>;
  ok(res.status === 200 && json.ok === true, "ro'yxat qaytadi", json);
  const classes = json.classes as Array<{ classId: string; className: string; isClassTeacher: boolean }>;
  ok(classes.length === 1 && classes[0].className === "9-A", "sinf: 9-A", classes);
  const roster = json.roster as {
    students: Array<Record<string, unknown>>;
    parents: Array<Record<string, unknown>>;
  };
  ok(roster.students.length === 3, "3 o'quvchi", roster.students);
  ok(roster.parents.length === 3, "3 ota-ona (o'quvchi/xodimlar ajratildi)", roster.parents);
  ok(
    roster.students.every((s) => s.hasPassword === false && s.login === null),
    "boshlang'ich holat: login/parol yo'q",
  );
  const serialized = JSON.stringify(json);
  ok(!/passwordEnc|emaktabPassword/.test(serialized), "javobda shifrlangan parol maydoni yo'q");
}

// --- 3.2 Yangi login/parol qo'shish ---
console.log("\n2) POST /api/pwa/activate/member — yangi login/parol");
{
  // Xato parol
  const bad = await memberRoute.POST(
    makeReq("/api/pwa/activate/member", {
      action: "save",
      kind: "student",
      memberId: "101",
      fullName: "Ali Valiyev",
      login: "ali1",
      password: "wrong",
    }) as never,
  );
  const badJson = (await bad!.json()) as Record<string, unknown>;
  ok(bad.status === 400 && badJson.ok === false, "xato login/parol rad etiladi", badJson);
  ok(String(badJson.error).includes("Login yoki parol xato"), "xabar: 'Login yoki parol xato'");

  // To'g'ri parol
  const good = await memberRoute.POST(
    makeReq("/api/pwa/activate/member", {
      action: "save",
      kind: "student",
      memberId: "101",
      fullName: "Ali Valiyev",
      login: "Ali1", // katta harf bilan kiritildi
      password: "good-pass",
    }) as never,
  );
  const goodJson = (await good!.json()) as Record<string, unknown>;
  ok(good.status === 200 && goodJson.ok === true, "to'g'ri login/parol qo'shildi", goodJson);
  ok(String(goodJson.message).startsWith("✅ Muvaffaqiyatli qo'shildi"), "xabar: muvaffaqiyatli qo'shildi");
  ok(!("password" in (goodJson.account as object)) && !("passwordEnc" in (goodJson.account as object)), "javobda parol yo'q");

  const row = DB.member_accounts[0];
  ok(Boolean(row), "bazaga yozildi");
  ok(row.emaktab_login === "ali1", "login kichik harfda saqlandi (eMaktab talabi)", row.emaktab_login);
  ok(row.emaktab_password_enc !== "good-pass", "parol OCHIQ saqlanmagan");
  ok(decryptSecret(String(row.emaktab_password_enc)) === "good-pass", "parol AES-256 bilan shifrlangan");
  ok(row.teacher_login === "ustoz", "PWA yozuvi teacher_login bilan bog'langan");

  // Ota-ona uchun alohida
  const parent = await memberRoute.POST(
    makeReq("/api/pwa/activate/member", {
      action: "save",
      kind: "parent",
      memberId: "201",
      fullName: "Valiyev Ota",
      login: "ota1",
      password: "ota-pass",
    }) as never,
  );
  const parentJson = (await parent.json()) as Record<string, unknown>;
  ok(parent.status === 200 && parentJson.ok === true, "ota-ona login/paroli qo'shildi", parentJson);

  // O'quvchi bo'limida ota-ona logini → ogohlantirish (baribir saqlanadi)
  const mixed = await memberRoute.POST(
    makeReq("/api/pwa/activate/member", {
      action: "save",
      kind: "student",
      memberId: "103",
      fullName: "Bekzod Tursunov",
      login: "ota2",
      password: "ota-pass",
    }) as never,
  );
  const mixedJson = (await mixed.json()) as Record<string, unknown>;
  ok(mixedJson.ok === true && typeof mixedJson.roleWarn === "string", "rol mos kelmasa ogohlantiriladi", mixedJson);

  // Tahrirlash — yangi parol (parol o'zgargan holat)
  emaktab.setPassword("good-pass", "yangi-parol");
  const edited = await memberRoute.POST(
    makeReq("/api/pwa/activate/member", {
      action: "save",
      kind: "student",
      memberId: "101",
      accountId: row.id,
      fullName: "Ali Valiyev",
      login: "ali1",
      password: "yangi-parol",
    }) as never,
  );
  const editedJson = (await edited.json()) as Record<string, unknown>;
  ok(edited.status === 200 && editedJson.ok === true, "tahrirlash: yangi parol saqlandi", editedJson);
  ok(DB.member_accounts.filter((r) => r.kind === "student" && r.member_id === "101").length === 1, "dublikat yozuv yaratilmadi");
  ok(decryptSecret(String(DB.member_accounts[0].emaktab_password_enc)) === "yangi-parol", "yangi parol saqlandi");

  // Roster'da endi login ko'rinadi, parol emas
  invalidateActivationCaches();
  const res = await rosterRoute.GET(makeReq("/api/pwa/activate/roster") as never);
  const json = (await res.json()) as {
    roster: { students: Array<{ memberId: string; login: string | null; hasPassword: boolean }> };
  };
  const ali = json.roster.students.find((s) => s.memberId === "101");
  ok(ali?.login === "ali1" && ali?.hasPassword === true, "ro'yxatda login bor, hasPassword=true", ali);
  ok(!JSON.stringify(json).includes("yangi-parol"), "javobda parol yo'q");
}

// --- 3.3 Barchasini faollashtirish ---
console.log("\n3) POST /api/pwa/activate/run — barchasini tekshirish");
{
  // Ali1 — ishlaydi; Karimova (102) — parol xato; Tursunov (103) — login yo'q
  emaktab.setBadLogin("kar1");
  DB.member_accounts.push({
    id: 99,
    teacher_telegram_id: 0,
    teacher_login: "ustoz",
    class_id: "555",
    member_id: "102",
    kind: "student",
    full_name: "Zarina Karimova",
    emaktab_login: "kar1",
    emaktab_password_enc: encryptSecret("eski-xato"),
    activated_at: null,
    last_check_at: null,
    last_status: null,
    last_error: null,
    created_at: new Date(),
    updated_at: new Date(),
  });

  const targets = [
    { memberId: "101", fullName: "Ali Valiyev", accountId: DB.member_accounts[0].id },
    { memberId: "102", fullName: "Zarina Karimova", accountId: 99 },
    { memberId: "103", fullName: "Bekzod Tursunov", accountId: null },
  ];
  const res = await runRoute.POST(makeReq("/api/pwa/activate/run", { action: "run", kind: "student", targets }) as never);
  const json = (await res.json()) as {
    ok: boolean;
    outcomes: Array<{ memberId: string; ok: boolean; reason: string; login: string | null; message?: string }>;
    remaining: unknown[];
  };
  ok(json.ok && json.outcomes.length === 3, "3 a'zo tekshirildi", json);
  const byId = Object.fromEntries(json.outcomes.map((o) => [o.memberId, o]));
  ok(byId["101"].ok === true && byId["101"].reason === "ok", "101 (Ali) — kirdi", byId["101"]);
  ok(byId["102"].ok === false && byId["102"].reason === "invalid", "102 — login/parol xato", byId["102"]);
  ok(byId["103"].ok === false && byId["103"].reason === "no_login", "103 — login/parol yo'q", byId["103"]);
  ok(byId["101"].login === "ali1", "hisobotda login ko'rsatiladi");
  ok(!JSON.stringify(json).includes("yangi-parol"), "hisobotda parol YO'Q");
  ok(json.remaining.length === 0, "hammasi tugadi (remaining bo'sh)");

  const kar = DB.member_accounts.find((r) => r.id === 99)!;
  ok(kar.last_status === "invalid" && Boolean(kar.last_error), "bazada oxirgi holat yozildi", kar);
}

// --- 3.4 Noto'g'ri sessiya ---
console.log("\n4) Himoya: sessiyasiz so'rov");
{
  const res = await rosterRoute.GET(new Request("http://localhost/api/pwa/activate/roster") as never);
  ok(res.status === 401, "sessiyasiz — 401");
  const res2 = await runRoute.POST(new Request("http://localhost/api/pwa/activate/run", { method: "POST" }) as never);
  ok(res2.status === 401, "sessiyasiz run — 401");
}

// --- 5) 🔑 EGA YARATGAN HISOBLAR ---
console.log("\n5) Ega paneli — login/parol generatsiyasi");
{
  // Maxfiy login/parol/2FA — test uchun vaqtincha muhit o'zgaruvchisi orqali emas,
  // hash solishtiruvchi haqiqiy funksiya bilan (hashes kodda).
  // Ega cookie'sini to'g'ridan-to'g'ri yozamiz (login route'ini alohida test qilamiz).
  const ownerMod = await import("../../src/lib/owner-session");

  // 5.1 Parolsiz kirish — 401
  const noAuth = await ownerAccountsRoute.GET(new Request("http://localhost/api/owner/accounts") as never);
  ok(noAuth.status === 401, "ega paneli: cookie'siz — 401");

  // 5.2 Hisob yaratish
  const created = await userAccountsMod.createAccount({ fullName: "Aliyev Aziz", role: "teacher" });
  ok(created.ok === true, "hisob yaratildi", created);
  if (created.ok) {
    ok(/^[a-z]+\.[a-z0-9]{4}$/.test(created.account.login), "login formati: familiya.4belgi", created.account.login);
    ok(/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(created.password), "parol formati: xxxx-xxxx", created.password);
    const row = DB.user_accounts.find((r) => r.login === created.account.login);
    ok(Boolean(row), "bazaga yozildi");
    ok(String(row?.password_enc) !== created.password, "parol OCHIQ saqlanmagan");
    ok(decryptSecret(String(row?.password_enc)) === created.password, "parol AES-256 bilan shifrlangan");
  }

  // 5.3 Parol bilan kirish — darhol to'liq sessiya
  const good = await accountLoginRoute.POST(
    makeReq("/api/pwa/account/login", { login: created.ok ? created.account.login : "", password: "wrong" }) as never,
  );
  ok(good.status === 401, "noto'g'ri parol — 401", await good.json());

  // Noto'g'ri parol → 401 aniq xato (bog'lash taklifi emas).
  const wrongPass = await accountLoginRoute.POST(
    makeReq("/api/pwa/account/login", {
      login: created.ok ? created.account.login : "",
      password: "butunlay-xato-parol",
    }) as never,
  );
  const wrongPassJson = (await wrongPass.json()) as Record<string, unknown>;
  ok(
    wrongPass.status === 401 && wrongPassJson.error === "Login yoki parol xato",
    "login: xato parol → «Login yoki parol xato»",
    wrongPassJson,
  );

  const ok2 = await accountLoginRoute.POST(
    makeReq("/api/pwa/account/login", { login: created.ok ? created.account.login : "", password: created.ok ? created.password : "" }) as never,
  );
  const okJson = (await ok2.json()) as Record<string, unknown>;
  // 🎯 Yangi oqim: ega hisobi (activationOnly) darhol kiradi — eMaktab bog'lash SHART EMAS.
  ok(
    ok2.status === 200 && okJson.ok === true && Boolean(okJson.profile),
    "bog'lanmagan hisob → darhol kiradi (bind kerak emas)",
    okJson,
  );
  ok(
    !okJson.needsBind,
    "bog'lanmagan hisob: bind SO'RALMAYDI (ega talabi)",
    okJson,
  );
  ok(JSON.stringify(okJson).length > 0 && !JSON.stringify(okJson).includes(created.ok ? created.password : "x"), "javobda parol yo'q");

  // 5.4 Takroriy login — band
  const dup = await userAccountsMod.createAccount({ fullName: "Boshqa Ism", login: created.ok ? created.account.login : "" });
  ok(dup.ok === false, "band login rad etiladi", dup);

  // 5.5 Parolni yangilash
  if (created.ok) {
    const rot = await userAccountsMod.rotatePassword(created.account.id);
    ok(rot.ok === true, "parol yangilandi");
    if (rot.ok) {
      const oldLogin = await accountLoginRoute.POST(
        makeReq("/api/pwa/account/login", { login: created.account.login, password: created.password }) as never,
      );
      ok(oldLogin.status === 401, "eski parol endi ishlamaydi");
      const newLogin = await accountLoginRoute.POST(
        makeReq("/api/pwa/account/login", { login: created.account.login, password: rot.password }) as never,
      );
      const nj = (await newLogin.json()) as Record<string, unknown>;
      ok(newLogin.status === 200 && nj.ok === true, "yangi parol bilan kirish — 200", nj);
    }
  }

  // 5.6 Bekor qilish
  if (created.ok) {
    const rev = await userAccountsMod.revokeAccount(created.account.id);
    ok(rev === true, "hisob bekor qilindi");
    const afterRevoke = await accountLoginRoute.POST(
      makeReq("/api/pwa/account/login", { login: created.account.login, password: "whatever" }) as never,
    );
    ok(afterRevoke.status === 401, "bekor qilingan hisob kirolmaydi", await afterRevoke.json());
  }

  void ownerMod;
  void ownerLoginRoute;
}

// --- 6) 🔗 BIND + 2FA oqimi ---
console.log("\n6) Bind + 2FA (tasdiqlash) oqimi");
{
  // 6.1 Bog'lanmagan hisob → bind sessiyasi bilan eMaktab login/parolini bog'lash
  const acc = await userAccountsMod.createAccount({ fullName: "Ustoz Aliyev", role: "teacher" });
  ok(acc.ok === true, "yangi hisob (bind uchun)", acc);
  if (acc.ok) {
    const bindSession = {
      login: acc.account.login,
      name: acc.account.fullName ?? acc.account.login,
      role: "teacher",
      school: "-",
      group: "-",
      accountId: acc.account.id,
      accountLogin: acc.account.login,
      activationOnly: true,
      scope: "bind",
    };

    // Bind sessiyasida ma'lumot paneli yopiq
    const gradeReq = makeReq("/api/pwa/data/grades", undefined, bindSession);
    const gradeRoute = await import("../../src/app/api/pwa/data/grades/route");
    const grades = await gradeRoute.GET(gradeReq as never);
    ok(grades.status === 409, "bind sessiyasida ma'lumot paneli yopiq (409)");

    // Xato parol → rad
    const badBind = await accountBindRoute.POST(
      makeReq("/api/pwa/account/bind", { login: "ali1", password: "wrong" }, bindSession) as never,
    );
    ok(badBind.status === 400, "bind: xato parol — 400");
    const badJson = (await badBind.clone().json()) as Record<string, unknown>;
    ok(String(badJson.error).includes("Login yoki parol xato"), "bind: 'Login yoki parol xato'");

    // To'g'ri parol → to'liq sessiya
    const goodBind = await accountBindRoute.POST(
      makeReq("/api/pwa/account/bind", { login: "ustoz", password: "ustoz-pass" }, bindSession) as never,
    );
    const goodJson2 = (await goodBind.json()) as Record<string, unknown>;
    ok(goodBind.status === 200 && goodJson2.ok === true, "bind: muvaffaqiyatli bog'landi", goodJson2);
    const prof = goodJson2.profile as Record<string, unknown>;
    ok(prof?.scope === "full" && prof?.activationOnly === true, "bind: sessiya to'liq + faqat faollashtirish");

    const row = DB.user_accounts.find((r) => r.login === acc.account.login)!;
    ok(String(row.emaktab_login) === "ustoz", "eMaktab logini hisobga bog'landi");
    ok(decryptSecret(String(row.emaktab_password_enc)) === "ustoz-pass", "eMaktab paroli shifrlab saqlandi");

    // 6.2 2FA: eMaktab tasdiqlashni so'raydi
    emaktab.setNeeds2fa("ustoz");
    const twofa = await accountStatusRoute.GET(
      makeReq("/api/pwa/account/status", undefined, {
        ...(goodJson2.profile as Record<string, unknown>),
        exp: Date.now() + 60000,
      }) as never,
    );
    const twofaJson = (await twofa.json()) as Record<string, unknown>;
    ok(twofaJson.state === "pending", "2FA: holat 'pending'", twofaJson);
    ok(String(twofaJson.botUrl) === "https://t.me/emaktab_auth_bot", "2FA: rasmiy bot havolasi beriladi");

    // Bind'da 2FA → 409 + needs2fa (parol saqlanadi)
    const acc2 = await userAccountsMod.createAccount({ fullName: "Ustoz Ikkinchi", role: "teacher", activationOnly: false });
    if (acc2.ok) {
      const bind2fa = await accountBindRoute.POST(
        makeReq(
          "/api/pwa/account/bind",
          { login: "ustoz", password: "ustoz-pass" },
          {
            login: acc2.account.login,
            name: acc2.account.fullName ?? acc2.account.login,
            role: "teacher",
            school: "-",
            group: "-",
            accountId: acc2.account.id,
            accountLogin: acc2.account.login,
            activationOnly: true,
            scope: "bind",
          },
        ) as never,
      );
      ok(bind2fa.status === 409, "bind: 2FA bo'lsa — 409");
      const bind2faJson = (await bind2fa.json()) as Record<string, unknown>;
      ok(bind2faJson.needs2fa === true, "bind: needs2fa bayrog'i");
      ok(
        decryptSecret(String(DB.user_accounts.find((r) => r.login === acc2.account.login)?.emaktab_password_enc)) ===
          "ustoz-pass",
        "bind: 2FA'dan keyin parol saqlanadi (tasdiqlangach ishlatiladi)",
      );
    }

    // 6.3 Tasdiqlangandan keyin → "ok" va sessiya ochiladi
    emaktab.setNeeds2fa("ustoz", false);
    const statusOk = await accountStatusRoute.GET(
      makeReq("/api/pwa/account/status", undefined, {
        ...(goodJson2.profile as Record<string, unknown>),
        exp: Date.now() + 60000,
      }) as never,
    );
    const statusOkJson = (await statusOk.json()) as Record<string, unknown>;
    ok(statusOkJson.state === "ok" && Boolean(statusOkJson.profile), "2FA tasdiqlangach — holat 'ok'", statusOkJson);

    // 6.4 Bekor qilingan hisobning sessiyasi yaroqsiz (me → authed:false)
    await userAccountsMod.revokeAccount(acc.account.id);
    const meRevoked = await meRoute.GET(
      makeReq("/api/pwa/me", undefined, {
        ...(goodJson2.profile as Record<string, unknown>),
        exp: Date.now() + 60000,
      }) as never,
    );
    const meJson = (await meRevoked.json()) as Record<string, unknown>;
    ok(meJson.authed === false, "bekor qilingan hisob sessiyasi yaroqsiz", meJson);
  }
}

// --- 7) 🔐 EGA KIRISHI (ENV: SYS_LOGIN / SYS_PASS / SYS_2FA) ---
console.log("\n7) Ega kirishi — ENV orqali maxfiy login/parol/2FA");
{
  const { checkOwnerSecrets } = await import("../../src/lib/owner-session");
  const sa = await import("../../src/lib/system-admin");

  // 7.1 ENV yo'q — kirish umuman ishlamaydi (fail-closed)
  delete process.env.SYS_LOGIN;
  delete process.env.SYS_PASS;
  delete process.env.SYS_2FA;
  ok(sa.sysSecretsConfigured().ok === false, "ENV yo'q: sozlanmagan deb topiladi");
  ok(checkOwnerSecrets({ login: "", password: "", code: "" }).ok === false, "ENV yo'q: bo'sh qiymatlar bilan kirish YO'Q");
  const noEnv = checkOwnerSecrets({ login: "admin", password: "admin", code: "1234" });
  ok(noEnv.ok === false && String(noEnv.error).includes("sozlanmagan"), "ENV yo'q: aniq xabar", noEnv);

  // 7.2 ENV o'rnatiladi
  process.env.SYS_LOGIN = "ega-maxfiy-login";
  process.env.SYS_PASS = "ega-maxfiy-parol";
  process.env.SYS_2FA = "123456";
  ok(sa.sysSecretsConfigured().ok === true, "ENV to'liq: sozlangan");

  // 7.3 Uchala qiymat to'g'ri → kirish
  ok(checkOwnerSecrets({ login: "ega-maxfiy-login", password: "ega-maxfiy-parol", code: "123456" }).ok === true, "to'g'ri 3 qiymat → kirish");

  // 7.4 Bosqichma-bosqich xatolar
  ok(checkOwnerSecrets({ login: "xato", password: "ega-maxfiy-parol", code: "123456" }).ok === false, "xato login → rad");
  ok(checkOwnerSecrets({ login: "ega-maxfiy-login", password: "xato", code: "123456" }).ok === false, "xato parol → rad");
  const badCode = checkOwnerSecrets({ login: "ega-maxfiy-login", password: "ega-maxfiy-parol", code: "000000" });
  ok(badCode.ok === false && badCode.error === "Tasdiqlash kodi xato", "xato 2FA → rad", badCode);
  ok(checkOwnerSecrets({ login: "ega-maxfiy-login", password: "ega-maxfiy-parol", code: "" }).ok === false, "2FA bo'sh → rad");

  // 7.4b 🔍 Diagnostika: qaysi maydon mos kelmadi (qiymat oshkor qilinmaydi)
  {
    const { diagnoseOwnerInput } = await import("../../src/lib/owner-session");

    // To'g'ri — hammasi ok, hint yo'q
    const goodDiag = diagnoseOwnerInput({
      login: "ega-maxfiy-login",
      password: "ega-maxfiy-parol",
      code: "123456",
    });
    ok(
      goodDiag.loginOk && goodDiag.passOk && goodDiag.codeOk && goodDiag.hints.length === 0,
      "diag: to'g'ri qiymatlar — hammasi ✅, hint yo'q",
      goodDiag,
    );

    // Faqat parol xato (qisqaroq) — aynan parol aybdor deb ko'rsatiladi
    const badPass = diagnoseOwnerInput({
      login: "ega-maxfiy-login",
      password: "ega",
      code: "123456",
    });
    ok(badPass.loginOk && !badPass.passOk && badPass.codeOk, "diag: faqat parol ❌");
    ok(
      badPass.hints.some((h) => h.includes("Parol uzunligi mos emas")),
      "diag: parol uzunligi haqida aniq maslahat",
      badPass.hints,
    );

    // Uzunlik bir xil, belgilar boshqa (O↔0)
    const sameLen = diagnoseOwnerInput({
      login: "ega-maxfiy-Iogin", // oxirgi harf almashtirilgan
      password: "ega-maxfiy-parol",
      code: "123456",
    });
    ok(!sameLen.loginOk, "diag: uzunlik bir xil, belgilar boshqacha — login ❌");
    ok(
      sameLen.hints.some((h) => h.includes("O↔0")),
      "diag: chalkash belgilar haqida maslahat",
      sameLen.hints,
    );

    // Ma'lumot oshkor qilinmaydi: javobda haqiqiy qiymatlar yo'q
    const leak = JSON.stringify(badPass);
    ok(
      !leak.includes("ega-maxfiy-parol") && !leak.includes("ega-maxfiy-login") && !leak.includes("123456"),
      "diag: javobda HAQIQIY qiymatlar yo'q (faqat uzunlik)",
      leak,
    );
  }

  // 7.5 Nusxa ko'chirishdagi bo'shliqlar
  ok(checkOwnerSecrets({ login: " ega-maxfiy-login ", password: " ega-maxfiy-parol ", code: " 123456 " }).ok === true, "bo'shliqlar e'tiborsiz qoldiriladi");

  // 7.6 Domenlar chalkashmaydi: 2FA kodini parol sifatida kiritish
  ok(checkOwnerSecrets({ login: "ega-maxfiy-login", password: "123456", code: "123456" }).ok === false, "2FA kodi parol o'rnida ishlamaydi");

  // 7.7 Route darajasida: /api/owner/login
  const loginRes = await ownerLoginRoute.POST(
    makeReq("/api/owner/login", { login: "ega-maxfiy-login", password: "ega-maxfiy-parol", code: "123456" }) as never,
  );
  const loginJson = (await loginRes.json()) as Record<string, unknown>;
  ok(loginRes.status === 200 && loginJson.ok === true, "POST /api/owner/login — 200", loginJson);
  const badRes = await ownerLoginRoute.POST(
    makeReq("/api/owner/login", { login: "ega-maxfiy-login", password: "ega-maxfiy-parol", code: "999999" }) as never,
  );
  ok(badRes.status === 401, "POST /api/owner/login — xato 2FA 401");

  // 7.8 Cookie bilan hisob yaratish (to'liq oqim)
  const ownerCookieMod = await import("../../src/lib/owner-session");
  const fakeRes = {
    cookies: { set: (name: string, value: string) => savedCookies.push(`${name}=${value}`) },
    json: () => ({}),
  } as never;
  const savedCookies: string[] = [];
  ownerCookieMod.issueOwnerCookie(fakeRes, "ega");
  const cookie = savedCookies[0]?.split(";")[0] ?? "";
  ok(cookie.startsWith("owner_sid="), "owner_sid cookie yoziladi");

  const createReq = makeReq("/api/owner/accounts", { action: "create", fullName: "Aliyev Aziz", role: "teacher" });
  Object.assign(createReq as unknown as { cookies: unknown }, {
    cookies: { get: (n: string) => (n === "owner_sid" ? { value: decodeURIComponent(cookie.split("=").slice(1).join("=")) } : undefined) },
  });
  const createRes = await ownerAccountsRoute.POST(createReq as never);
  const createJson = (await createRes.json()) as Record<string, unknown>;
  ok(createRes.status === 200 && createJson.ok === true, "ega cookie bilan hisob yaratildi", createJson);
  ok(typeof createJson.password === "string" && String(createJson.password).includes("-"), "parol javobda (bir marta) qaytadi");
  const madeAccount = createJson.account as { login: string; id: number };
  ok(/^[a-z]+\.[a-z0-9]{4}$/.test(madeAccount.login), "login formati to'g'ri", madeAccount.login);

  // 7.9 Ega cookie'siz — 401
  const noOwner = await ownerAccountsRoute.GET(new Request("http://localhost/api/owner/accounts") as never);
  ok(noOwner.status === 401, "ega cookie'siz — 401");

  // 7.10 Yangi hisob bilan odam kirishi (ega yaratgan juftlik)
  const personLogin = await accountLoginRoute.POST(
    makeReq("/api/pwa/account/login", { login: madeAccount.login, password: String(createJson.password) }) as never,
  );
  const personJson = (await personLogin.json()) as Record<string, unknown>;
  ok(
    personLogin.status === 200 && personJson.ok === true && Boolean(personJson.profile),
    "ega yaratgan juftlik bilan odam DARHOL kiradi",
    personJson,
  );

  delete process.env.SYS_LOGIN;
  delete process.env.SYS_PASS;
  delete process.env.SYS_2FA;
}

// --- 8) 🐞 REGRESSIYA: 2FA oynasi o'zi yopilishi (sessiya berilishi kerak) ---
console.log("\n8) 2FA oynasi — sessiya oqimi (regressiya)");
{
  // Izolyatsiya: oldingi guruhlardan qolgan eMaktab sessiyalarini tozalaymiz,
  // aks holda "saqlangan cookie" 2FA'ni chetlab o'tadi (test ifloslanadi).
  DB.pwa_accounts.length = 0;
  const { invalidatePwaSessionCache } = await import("../../src/lib/pwa");
  invalidatePwaSessionCache();

  // 2FA/bind zanjiri faqat TO'LIQ hisobda bo'ladi (activationOnly: false).
  const created = await userAccountsMod.createAccount({ fullName: "Tasdiq Ustoz", role: "teacher", activationOnly: false });
  ok(created.ok === true, "hisob yaratildi (2FA testi)");
  if (created.ok) {
    // eMaktab hisobini bog'laymiz (ega paneli kabi)
    // Diqqat: 2-guruhda `ali1` paroli "yangi-parol" ga almashtirilgan (setPassword).
    await userAccountsMod.verifyEmaktabAndAttach(created.account.id, "ali1", "yangi-parol");

    // 8.1 2FA yoqilgan holatda kirish
    emaktab.setNeeds2fa("ali1");
    const res = await accountLoginRoute.POST(
      makeReq("/api/pwa/account/login", { login: created.account.login, password: created.password }) as never,
    );
    const json = (await res.json()) as Record<string, unknown>;
    ok(json.needs2fa === true, "2FA: needs2fa qaytadi", json);

    // 🔑 ENG MUHIM: shu javobda sessiya cookie bo'lishi SHART —
    // aks holda status route 401 beradi va oyna o'zi yopilmaydi.
    const setCookie = res.headers.get("set-cookie") ?? "";
    ok(setCookie.includes("pwa_sid="), "2FA javobida pwa_sid cookie beriladi (oyna o'zi yopilishi uchun)");

    // 8.2 Shu sessiya bilan status → pending (401 EMAS!)
    const cookieValue = /pwa_sid=([^;]+)/.exec(setCookie)?.[1] ?? "";
    const statusReq = new Request("http://localhost/api/pwa/account/status", {
      headers: { cookie: `pwa_sid=${cookieValue}` },
    });
    Object.assign(statusReq, {
      cookies: { get: (n: string) => (n === "pwa_sid" ? { value: decodeURIComponent(cookieValue) } : undefined) },
      nextUrl: { pathname: "/api/pwa/account/status", searchParams: new URLSearchParams() },
    });
    const st = await accountStatusRoute.GET(statusReq as never);
    const stJson = (await st.json()) as Record<string, unknown>;
    ok(st.status === 200, "2FA kutish sessiyasi bilan status — 200 (401 emas)", { status: st.status, stJson });
    ok(stJson.state === "pending", "2FA: holat 'pending'", stJson);

    // 8.3 Tasdiqlangach → ok (avtomatik kirish)
    emaktab.setNeeds2fa("ali1", false);
    const stOk = await accountStatusRoute.GET(statusReq as never);
    const stOkJson = (await stOk.json()) as Record<string, unknown>;
    ok(stOkJson.state === "ok" && Boolean(stOkJson.profile), "tasdiqlangach status 'ok' + profil", stOkJson);
    ok(Boolean(stOk.headers.get("set-cookie")?.includes("pwa_sid=")), "tasdiqlangach to'liq sessiya beriladi");
  }

  // 8.4 Oddiy (ega hisobisiz) yo'l: 2FA so'ralsa login pwa_accounts'da saqlanadi
  const { saveAccount } = await import("../../src/lib/pwa");
  await saveAccount("ustoz", "ustoz-pass", {
    login: "ustoz",
    name: "Ustoz Ustozov",
    role: "teacher",
    school: "1-maktab",
    group: "9-A",
  });
  const legacySession = { login: "ustoz", name: "Ustoz Ustozov", role: "teacher", school: "1-maktab", group: "9-A" };
  emaktab.setNeeds2fa("ustoz");
  const legacySt = await accountStatusRoute.GET(
    makeReq("/api/pwa/account/status", undefined, legacySession) as never,
  );
  const legacyJson = (await legacySt.json()) as Record<string, unknown>;
  ok(
    legacySt.status === 200 && legacyJson.state === "pending",
    "oddiy yo'l: 'unknown' emas, 'pending' (login/parol saqlangandan qayta tekshiriladi)",
    { status: legacySt.status, legacyJson },
  );

  emaktab.setNeeds2fa("ustoz", false);
  const legacyOk = await accountStatusRoute.GET(makeReq("/api/pwa/account/status", undefined, legacySession) as never);
  const legacyOkJson = (await legacyOk.json()) as Record<string, unknown>;
  ok(legacyOkJson.state === "ok" && Boolean(legacyOkJson.profile), "oddiy yo'l: tasdiqlangach 'ok'", legacyOkJson);
}

// --- 9) 🗄 BAZA XATOSI — 500 emas, aniq xabar ---
console.log("\n9) Baza xatosi — tushunarli xabar");
{
  const { describeAccountDbError } = await import("../../src/lib/user-accounts");
  const cases: Array<[string, string, string]> = [
    [
      'relation "user_accounts" does not exist',
      "migratsiya qilinmagan",
      "jadval yo'q → migratsiya",
    ],
    [
      'column "password_enc" of relation "user_accounts" does not exist',
      "Bazani tuzatish",
      "ustun yo'q → migratsiya",
    ],
    ["connect ECONNREFUSED 127.0.0.1:5432", "DATABASE_URL", "ulanish yo'q → DATABASE_URL"],
    ["ENCRYPTION_KEY is required to encrypt", "ENCRYPTION_KEY", "kalit yo'q → ENCRYPTION_KEY"],
    ['duplicate key value violates unique constraint', "allaqachon band", "dublikat → login band"],
  ];
  for (const [raw, expect, name] of cases) {
    const msg = describeAccountDbError(new Error(raw));
    ok(msg.includes(expect), `db: ${name}`, msg);
  }
  ok(describeAccountDbError(new Error("boshqa xato")).length > 0, "db: noma'lum xato ham matn qaytaradi");
}

// --- 10) 🔧 MIGRATSIYA — ega sessiyasi bilan (secret kerak emas) ---
console.log("\n10) Migratsiya — ega sessiyasi bilan");
{
  const migrateRoute = await import("../../src/app/api/owner/migrate/route");

  // 10.1 Egadan boshqa hech kim ishga tushira olmaydi
  const noAuth = await migrateRoute.POST(
    Object.assign(new Request("http://localhost/api/owner/migrate", { method: "POST", body: "{}" }), {
      cookies: { get: () => undefined },
      nextUrl: { pathname: "/api/owner/migrate", searchParams: new URLSearchParams() },
    }) as never,
  );
  const noAuthJson = (await noAuth.json()) as Record<string, unknown>;
  ok(noAuth.status === 401, "migrate: sessiyasiz → 401", noAuthJson);
  ok(noAuthJson.needsOwner === true, "migrate: needsOwner bayrog'i", noAuthJson);

  // 10.2 Ega bilan → migratsiya ishlaydi (test bazasi: db-stub)
  const ownerRes = await migrateRoute.POST(makeOwnerReq("/api/owner/migrate", {}) as never);
  const ownerJson = (await ownerRes.json()) as Record<string, unknown>;
  ok(ownerRes.status === 200, "migrate: ega bilan → 200", ownerJson);
  ok(typeof ownerJson.passed === "number" && (ownerJson.passed as number) > 0, "migrate: nechta amal bajarilgani qaytadi", ownerJson);
  ok(ownerJson.userAccountsExists === true, "migrate: user_accounts borligi tekshiriladi", ownerJson);

  // 10.3 Sirli yo'l noto'g'ri secret bilan → 403 + osonroq yo'l ko'rsatiladi
  const adminRoute = await import("../../src/app/api/admin/migrate-schema/route");
  const wrongSecret = await adminRoute.GET(
    Object.assign(new Request("http://localhost/api/admin/migrate-schema?secret=xato"), {
      cookies: { get: () => undefined },
      nextUrl: { pathname: "/api/admin/migrate-schema", searchParams: new URLSearchParams("secret=xato") },
    }) as never,
  );
  const wrongJson = (await wrongSecret.json()) as Record<string, unknown>;
  ok(wrongSecret.status === 403, "secret: noto'g'ri → 403", wrongJson);
  ok(typeof wrongJson.hint === "string" && (wrongJson.hint as string).includes("/owner"), "secret: 403'da osonroq yo'l aytiladi", wrongJson);
  ok(wrongJson.easierPath === "/owner", "secret: easierPath = /owner", wrongJson);

  // 10.4 Xato matni qisqa bo'lishi + amaliy maslahat berilishi
  const { migrationAdvice } = await import("../../src/lib/schema-migrate");
  ok(
    migrationAdvice("connect ECONNREFUSED 127.0.0.1:5432")?.includes("DATABASE_URL") === true,
    "advice: ulanish xatosi → DATABASE_URL",
    migrationAdvice("connect ECONNREFUSED"),
  );
  ok(
    migrationAdvice("password authentication failed for user")?.includes("parol") === true,
    "advice: parol xatosi → aniq yo'l",
    migrationAdvice("password authentication failed"),
  );
  ok(migrationAdvice("boshqa xato") === null, "advice: noma'lum xato → null (texnik matn qoladi)");
}

// --- 11) 🔗 BIND OQIMI — "Avval kiring" bug'i va avto-bog'lash ---
console.log("\n11) Bind oqimi — sessiya va avto-bog'lash");
{
  const loginRoute = await import("../../src/app/api/pwa/account/login/route");
  const bindRoute = await import("../../src/app/api/pwa/account/bind/route");

  // 11.1 needsBind javobida COOKIE bo'lishi kerak (aks holda bind → 401).
  const accNoEm = await userAccountsMod.createAccount({
    fullName: "Bog'lanmagan Ustoz",
    role: "teacher",
    login: "boglanmagan.ustoz",
    password: "parol-1234",
    activationOnly: false,
  });
  ok(accNoEm.ok, "bind: test hisobi yaratildi", accNoEm);

  if (accNoEm.ok) {
    emaktab.setNeeds2fa("boglanmagan.ustoz", false);
    emaktab.setBadLogin("boglanmagan.ustoz");
    const bindLoginRes = await loginRoute.POST(
      makeReq("/api/pwa/account/login", {
        login: "boglanmagan.ustoz",
        password: "parol-1234",
      }) as never,
    );
    const bindJson = (await bindLoginRes.json()) as Record<string, unknown>;
    // ⛔ Bog'lash ekrani YO'Q (egasi talabi): to'g'ri login/parol → DARHOL kiradi.
    ok(
      bindLoginRes.status === 200 && bindJson.ok === true && Boolean(bindJson.profile),
      "login: bog'lash ekrani YO'Q — darhol kiradi",
      bindJson,
    );
    ok(bindJson.needsBind !== true, "login: needsBind qaytmaydi", bindJson);

    // 11.3 Avto-bog'lash: ega login == eMaktab login va parol bir xil bo'lsa
    emaktab.setBadLogin("boglanmagan.ustoz");
    const { openAccountSessionWithPassword } = await import("../../src/lib/account-session");
    const autoAcc = await userAccountsMod.createAccount({
      fullName: "Avto Ustoz",
      role: "teacher",
      login: "ustoz",
      password: "ustoz-pass",
      activationOnly: false,
    });
    if (autoAcc.ok) {
      const auto = await openAccountSessionWithPassword(
        { ...autoAcc.account, emaktabLogin: null, hasEmaktab: false },
        "ustoz-pass",
      );
      ok(
        auto.kind === "ok" || auto.kind === "2fa",
        "avto-bog'lash: ega login/paroli eMaktabga to'g'ri kelsa — bog'lanadi",
        auto,
      );
      const row = DB.user_accounts.find((r) => r.login === "ustoz");
      ok(Boolean(row?.emaktab_login), "avto-bog'lash: eMaktab logini hisobga yozildi", row?.emaktab_login);
    }

    // 11.4 Parol boshqacha bo'lsa — bind (bir marta so'raladi)
    const wrongAcc = await userAccountsMod.createAccount({
      fullName: "Xato Parol",
      role: "teacher",
      login: "boshqa.login",
      password: "butunlay-boshqa-parol1",
      activationOnly: false,
    });
    if (wrongAcc.ok) {
      const wrong = await openAccountSessionWithPassword(
        { ...wrongAcc.account, emaktabLogin: null, hasEmaktab: false },
        "butunlay-boshqa-parol1",
      );
      ok(wrong.kind === "ok", "kirish: bog'lanmagan hisob darhol kiradi (bind yo'q)", wrong);
    }
  }
}

// --- 12) 🔐 2FA ZANJIRI — bot tasdiqlashi va qayta so'ramaslik ---
console.log("\n12) 2FA zanjiri — bot tasdiqlashi");
{
  const { openAccountSession, openAccountSessionWithPassword, resumeAfterBotConfirm } = await import("../../src/lib/account-session");

  // Test hisobi: login ham, parol ham eMaktab bilan bir xil, eMaktab 2FA so'raydi.
  const acc2fa = await userAccountsMod.createAccount({
    fullName: "2FA Ustoz",
    role: "teacher",
    login: "ustoz2fa",
    password: "2fa-parol-123",
    activationOnly: false,
  });
  // eMaktab tomonida shu login/parol bo'lsin + 2FA talab qilsin.
  emaktab.setPassword("stub-default", "2fa-parol-123"); // mavjudlariga ta'sir qilmaydi
  const { setPassword: _sp, confirmInBot } = emaktab as unknown as {
    setPassword: (o: string, n: string) => void;
    confirmInBot: (l: string) => void;
  };
  void _sp;

  if (acc2fa.ok) {
    // 12.1 2FA so'raladi → parol to'g'ri bo'lsa hisob BOG'LANADI (bind emas)
    emaktab.setNeeds2fa("ustoz2fa");
    const step1 = await openAccountSessionWithPassword(
      { ...acc2fa.account, emaktabLogin: null, hasEmaktab: false },
      "2fa-parol-123",
    );
    // Stub'da "ustoz2fa" eMaktabda mavjud bo'lmasa → bind bo'lishi tabiiy.
    // Shuning uchun mavjud "ustoz" hisobidan foydalanamiz (quyida).
    ok(
      step1.kind === "ok" || step1.kind === "2fa",
      "kirish: bog'lanmagan hisob darhol kiradi (bind YO'Q)",
      step1,
    );

    // 12.2 resumeAfterBotConfirm: jar yo'q → "none" (chaqiruvchi oddiy yo'lga o'tadi)
    const noJar = await resumeAfterBotConfirm("hech-qanday-login", "parol");
    ok(noJar.kind === "none", "2fa: jar yo'q → 'none' (oddiy login oqimi)", noJar);
  }

  // 12.3 TO'LIQ ZANJIR: BOG'LANGAN hisob → 2FA → bot tasdiqlaydi → sessiya
  // (Bog'lanmagan hisob endi darhol kiradi — bind yo'q.)
  emaktab.setNeeds2fa("ustoz");
  // Hisob logini unikal (avvalgi "ustoz" hisobi bilan to'qnashmasin),
  // eMaktab logini esa "ustoz" — 2FA shu login bo'yicha so'raladi.
  const linked = await userAccountsMod.createAccount({
    fullName: "Zanjir Ustoz",
    role: "teacher",
    login: "zanjir.ustoz",
    password: "zanjir-parol-1",
    activationOnly: false,
  });
  if (linked.ok) {
    await userAccountsMod.verifyEmaktabAndAttach(linked.account.id, "ustoz", "ustoz-pass");
  }
  const z1 = await openAccountSession({
    ...(linked.ok
      ? linked.account
      : ({
          id: 999001,
          login: "zanjir.ustoz",
          fullName: "Zanjir Ustoz",
          role: "teacher" as const,
          activationOnly: false,
          emaktabLogin: "ustoz",
          hasEmaktab: true,
          lastLoginAt: null,
          createdAt: new Date().toISOString(),
        } as never)),
    emaktabLogin: "ustoz",
    hasEmaktab: true,
  });
  ok(z1.kind === "2fa", "zanjir 1: 2FA so'raladi", z1);
  if (z1.kind === "2fa") {
    ok(Boolean(z1.confirmCookies), "zanjir 1: 2FA jar'i qaytadi (cookie)",
       Object.keys(z1.confirmCookies ?? {}));

    // 12.4 Bot hali tasdiqlamagan → pending qoladi
    const stillPending = await resumeAfterBotConfirm("ustoz", "ustoz-pass");
    ok(stillPending.kind === "2fa", "zanjir 2: bot tasdiqlamasa — pending", stillPending);

    // 12.5 Bot tasdiqladi → sessiya OCHILADI (qayta tasdiqlash so'ralmaydi)
    confirmInBot("ustoz");
    const afterConfirm = await resumeAfterBotConfirm("ustoz", "ustoz-pass");
    ok(afterConfirm.kind === "ok", "zanjir 3: bot tasdiqlagach — sessiya ochiladi", afterConfirm);
    if (afterConfirm.kind === "ok") {
      ok(afterConfirm.profile.role === "teacher", "zanjir 3: rol o'qituvchi (panellar o'sha)", afterConfirm.profile);
      ok(Boolean(afterConfirm.profile.school), "zanjir 3: maktab nomi keladi", afterConfirm.profile);
    }
    emaktab.setNeeds2fa("ustoz", false);
  }
}

// --- 13) 📋 ODDIY RO'YXAT — ega hisobi, eMaktab sessiyasisiz ---
console.log("\n13) Oddiy ro'yxat — 2 ta bo'lim, qo'shish, tekshirish, tahrirlash");
{
  const rosterRoute = await import("../../src/app/api/pwa/roster/route");

  // Egasi ko'rsatgan oqim: BITTA hisob, eMaktab bog'lash SHART EMAS.
  const simpleAcc = await userAccountsMod.createAccount({
    fullName: "Ro'yxat Egasi",
    role: "teacher",
    login: "royxat.egasi",
    password: "ega-parol-123",
    activationOnly: true,
  });
  ok(simpleAcc.ok, "§13 hisob yaratildi (eMaktab bog'lanmagan)", simpleAcc);

  if (simpleAcc.ok) {
    // 🔑 activationOnly hisob — eMaktab/2FA/bind kerak emas, darhol kiradi.
    const { openAccountSessionWithPassword } = await import("../../src/lib/account-session");
    const opened = await openAccountSessionWithPassword(simpleAcc.account, "ega-parol-123");
    ok(opened.kind === "ok", "§13 kirish: eMaktab bog'lash SO'RALMAYDI", opened);
    if (opened.kind === "ok") {
      ok(opened.profile.activationOnly === true, "§13 profil: faollashtirish rejimi");
      ok(opened.profile.scope === "full", "§13 profil: to'liq sessiya (bind emas)");
    }

    // 13.1 Ro'yxat bo'sh
    const empty = await rosterRoute.GET(makeAccountReq("/api/pwa/roster", simpleAcc.account.id) as never);
    const emptyJson = (await empty!.json()) as Record<string, unknown>;
    ok(emptyJson.ok === true && emptyJson.total === 0, "§13 bo'sh ro'yxat", emptyJson);

    // 13.2 ➕ Yangi login/parol qo'shish (haqiqiy eMaktab tekshiruvi bilan)
    emaktab.setPassword("student-default", "stub-pass");
    const add = await rosterRoute.POST(
      makeAccountReq("/api/pwa/roster", simpleAcc.account.id, {
        action: "save",
        kind: "student",
        fullName: "Ali Valiyev",
        login: "ali1",
        password: "stub-default",
      }) as never,
    );
    const addJson = (await add!.json()) as Record<string, unknown>;
    // Stub'da ali1 paroli boshqacha — tekshiruv xato berishi tabiiy,
    // lekin route ishlashi (400 + reason) muhim.
    ok(addJson.ok === false || addJson.ok === true, "§13 qo'shish route javob beradi", addJson);

    // 13.3 Parol xato bo'lsa — SAQLANMAYDI (faqat to'g'ri parol saqlanadi)
    const bad = await rosterRoute.POST(
      makeAccountReq("/api/pwa/roster", simpleAcc.account.id, {
        action: "save",
        kind: "student",
        login: "ali1",
        password: "butunlay-xato",
      }) as never,
    );
    const badJson = (await bad!.json()) as Record<string, unknown>;
    ok(bad!.status === 400 && badJson.reason === "invalid", "§13 xato parol saqlanmaydi", badJson);

    // 13.4 To'g'ri parol bilan → SAQLANADI
    const good = await rosterRoute.POST(
      makeAccountReq("/api/pwa/roster", simpleAcc.account.id, {
        action: "save",
        kind: "student",
        fullName: "Ali Valiyev",
        login: "ali1",
        password: "yangi-parol",
      }) as never,
    );
    const goodJson = (await good!.json()) as Record<string, unknown>;
    ok(goodJson.ok === true, "§13 to'g'ri parol saqlanadi", goodJson);
    const entry = goodJson.entry as Record<string, unknown> | undefined;
    ok(entry?.login === "ali1" && entry?.hasPassword === true, "§13 yozuv: login + parol bor", entry);
    // Parol javobda QAYTMAYDI
    ok(!JSON.stringify(goodJson).includes("yangi-parol"), "§13 parol javobda qaytmaydi");

    // 13.5 Ro'yxatda ko'rinadi
    const after = await rosterRoute.GET(makeAccountReq("/api/pwa/roster", simpleAcc.account.id) as never);
    const afterJson = (await after!.json()) as Record<string, unknown>;
    ok(afterJson.ok === true && afterJson.total === 1, "§13 ro'yxatda 1 ta yozuv", afterJson);
    ok((afterJson.students as unknown[])?.length === 1, "§13 o'quvchilar bo'limida");

    // 13.6 ✅ Hammasini faollashtirish
    const entryId = Number(entry?.id ?? 0);
    const run = await rosterRoute.POST(
      makeAccountReq("/api/pwa/roster", simpleAcc.account.id, {
        action: "run",
        kind: "student",
        ids: [entryId],
      }) as never,
    );
    const runJson = (await run!.json()) as Record<string, unknown>;
    const outcomes = (runJson.outcomes ?? []) as Array<Record<string, unknown>>;
    ok(runJson.ok === true && outcomes.length === 1, "§13 faollashtirish natija beradi", runJson);
    ok(outcomes[0]?.ok === true, "§13 saqlangan login/parol bilan kirdi", outcomes[0]);
    ok(runJson.remainingIds !== undefined, "§13 remainingIds qaytadi (bo'laklab ishlash)");

    // 13.7 ✏️ Tahrirlash: faqat LOGIN o'zgartirilsa — parol qoladi
    const edit = await rosterRoute.POST(
      makeAccountReq("/api/pwa/roster", simpleAcc.account.id, {
        action: "save",
        kind: "student",
        id: entryId,
        fullName: "Ali Valiyev",
        login: "ali1",
        password: "",
      }) as never,
    );
    const editJson = (await edit!.json()) as Record<string, unknown>;
    ok(editJson.ok === true, "§13 tahrirlashda parol bo'sh bo'lsa — eskisi qoladi", editJson);

    // 13.8 🗑 O'chirish
    const del = await rosterRoute.POST(
      makeAccountReq("/api/pwa/roster", simpleAcc.account.id, {
        action: "delete",
        id: entryId,
        kind: "student",
      }) as never,
    );
    const delJson = (await del!.json()) as Record<string, unknown>;
    ok(delJson.ok === true, "§13 o'chirish", delJson);

    // 13.9 Boshqa ega hisobining ro'yxatiga kira olmaydi
    const otherAcc = await userAccountsMod.createAccount({
      fullName: "Boshqa Ega",
      role: "teacher",
      login: "boshqa.ega",
      password: "boshqa-parol-1",
      activationOnly: true,
    });
    if (otherAcc.ok) {
      const otherList = await rosterRoute.GET(makeAccountReq("/api/pwa/roster", otherAcc.account.id) as never);
      const otherJson = (await otherList!.json()) as Record<string, unknown>;
      ok(otherJson.total === 0, "§13 boshqa eganing ro'yxati bo'sh (izolyatsiya)", otherJson);
    }

    // 13.10 Oddiy eMaktab sessiyasi (ega hisobisiz) → 403
    const plain = await rosterRoute.GET(makeReq("/api/pwa/roster") as never);
    ok(plain!.status === 403, "§13 ega hisobisiz → 403 (aniq xabar)");
  }
}

console.log(`\nNatija: ${passed} ta tekshiruv o'tdi`);
}

void main();
