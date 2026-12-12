// 🧪 Smoke-test uchun in-memory baza — drizzle so'rovlarini HAQIQIY shaklda qabul qiladi.
// Faqat scripts/dev/api-smoke.ts ishlatadi (@/db import hook orqali almashtiriladi).
//
// Qo'llab-quvvatlanadi: select/insert/update/delete + where(and/or/eq/inArray/sql`...`),
// limit, orderBy, returning — faqat loyiha kodida ishlatilgan shakllarda.

type Row = Record<string, unknown>;
type TableName = "member_accounts" | "pwa_accounts" | "bot_users" | "pwa_credentials" | "user_accounts";

export const DB: Record<TableName, Row[]> = {
  member_accounts: [],
  pwa_accounts: [],
  bot_users: [],
  pwa_credentials: [],
  user_accounts: [],
};

let nextId = 1;

const TABLE_SYMBOL = Symbol.for("drizzle:Name");

function tableName(table: unknown): TableName {
  const name = (table as Record<symbol, unknown>)[TABLE_SYMBOL];
  if (typeof name !== "string" || !(name in DB)) throw new Error(`db-stub: noma'lum jadval ${String(name)}`);
  return name as TableName;
}

function rowsOf(table: unknown): Row[] {
  return DB[tableName(table)];
}

// ---------------------------------------------------------------------------
// SQL shartlari: maydon nomini biladigan kolonkalar + literal qiymatlar
// ---------------------------------------------------------------------------

type Tok =
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "col"; name: string }
  | { kind: "op"; op: "=" | "and" | "or" | "in" | "is-null" | "is-not-null" }
  | { kind: "val"; value: unknown }
  | { kind: "list"; values: unknown[] };

function colName(node: unknown): string | null {
  const n = node as { name?: unknown; columnType?: unknown };
  if (n && typeof n.name === "string" && typeof n.columnType === "string") return n.name;
  return null;
}

function tokenize(node: unknown, out: Tok[]): void {
  const ctor = (node as object)?.constructor?.name;
  if (ctor === "SQL") {
    const chunks = (node as { queryChunks?: unknown[] }).queryChunks ?? [];
    for (const ch of chunks) tokenize(ch, out);
    return;
  }
  if (ctor === "StringChunk") {
    const raw = String((node as { value: unknown }).value ?? "");
    // Bo'sh chunk'lar — shovqin; qolganlari operator yoki qavs.
    for (const piece of raw.split(/(\(|\))/)) {
      if (!piece) continue;
      if (piece.trim() === "(") out.push({ kind: "open" });
      else if (piece.trim() === ")") out.push({ kind: "close" });
      else {
        const t = piece.trim().toLowerCase();
        if (t === "and" || t === "or") out.push({ kind: "op", op: t });
        else if (t === "=") out.push({ kind: "op", op: "=" });
        else if (t === "in") out.push({ kind: "op", op: "in" });
        // drizzle isNull(...) / isNotNull(...) — "<col> is null" / "<col> is not null"
        else if (t === "is null") out.push({ kind: "op", op: "is-null" });
        else if (t === "is not null") out.push({ kind: "op", op: "is-not-null" });
        else {
          // lower(...) kabi funksiya o'rami — maydon ustida ishlatilmaydi, o'tkazamiz.
        }
      }
    }
    return;
  }
  const name = colName(node);
  if (name) {
    out.push({ kind: "col", name });
    return;
  }
  if (Array.isArray(node)) {
    // drizzle `inArray`: Param'lar massivi — bitta "in" ro'yxatiga yig'amiz.
    const values: unknown[] = [];
    for (const item of node) {
      if (item && typeof item === "object" && "value" in item) values.push((item as { value: unknown }).value);
    }
    out.push({ kind: "list", values });
    return;
  }
  const anyNode = node as { value?: unknown; constructor?: { name?: string } };
  if (anyNode && typeof anyNode === "object" && "value" in anyNode) {
    out.push({ kind: "val", value: anyNode.value });
    return;
  }
  // Noma'lum chunk — e'tiborsiz.
}

type Cond = (row: Row) => boolean;

export function debugTokens(condition: unknown): Tok[] {
  const toks: Tok[] = [];
  tokenize(condition, toks);
  return toks;
}

export function parseCond(condition: unknown): Cond {
  const toks: Tok[] = [];
  tokenize(condition, toks);
  let i = 0;

  function primary(): Cond {
    const t = toks[i];
    if (!t) return () => true;
    if (t.kind === "open") {
      i++;
      const inner = disjunction();
      if (toks[i]?.kind === "close") i++;
      return inner;
    }
    if (t.kind === "col") {
      i++;
      const op = toks[i] as Tok | undefined;
      if (op?.kind === "op" && op.op === "=") {
        i++;
        const v = toks[i];
        i++;
        const want = v?.kind === "val" ? v.value : undefined;
        return (row) => String(row[t.name] ?? "") === String(want ?? "");
      }
      if (op?.kind === "op" && op.op === "in") {
        i++;
        const v = toks[i];
        i++;
        const list = v?.kind === "list" ? v.values : [];
        return (row) => list.some((x) => String(x) === String(row[t.name]));
      }
      // `in` kutilgan, lekin token oqimida boshqacha kelsa — keyingi list token.
      if (op?.kind === "list") {
        i++;
        return (row) => op.values.some((x) => String(x) === String(row[t.name]));
      }
      if (op?.kind === "op" && op.op === "is-null") {
        i++;
        return (row) => row[t.name] === null || row[t.name] === undefined;
      }
      if (op?.kind === "op" && op.op === "is-not-null") {
        i++;
        return (row) => row[t.name] !== null && row[t.name] !== undefined;
      }
      return () => true;
    }
    i++;
    return () => true;
  }

  function conjunction(): Cond {
    let left = primary();
    while (toks[i]?.kind === "op" && (toks[i] as { op: string }).op === "and") {
      i++;
      const right = primary();
      const l = left;
      left = (row) => l(row) && right(row);
    }
    return left;
  }

  function disjunction(): Cond {
    let left = conjunction();
    while (toks[i]?.kind === "op" && (toks[i] as { op: string }).op === "or") {
      i++;
      const right = conjunction();
      const l = left;
      left = (row) => l(row) || right(row);
    }
    return left;
  }

  // Eng tashqi darajadagi `(`/`)` — and()/or() o'ramlari.
  const result = disjunction();
  return result;
}

// ---------------------------------------------------------------------------
// Jadval kolonkalari: camelCase kalit → snake_case ustun
// ---------------------------------------------------------------------------

function keyToSnake(table: unknown): Map<string, string> {
  const map = new Map<string, string>();
  for (const k of Object.keys(table as Record<string, unknown>)) {
    if (k === "enableRLS") continue; // drizzle helper — kolonka emas
    const name = colName((table as Record<string, unknown>)[k]);
    if (name) map.set(k, name);
  }
  return map;
}

function normalizeValues(table: unknown, values: Row): Row {
  const map = keyToSnake(table);
  const out: Row = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    out[map.get(k) ?? k] = v;
  }
  return out;
}

/**
 * drizzle `.select({ colName: table.col })` / `.returning({ id: table.id })` —
 * natija kalitlari camelCase bo'lib qaytadi. Bo'sh selekt (`select()`) — butun qator.
 */
function toCamel(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  }
  return out;
}

function project(rows: Row[], fields?: Record<string, unknown>): Row[] {
  // Drizzle natijani camelCase kalitlar bilan qaytaradi — stub ham shunday.
  if (!fields) return rows.map(toCamel);
  const pairs = Object.entries(fields)
    .map(([k, col]) => [k, colName(col)] as const)
    .filter((p): p is readonly [string, string] => Boolean(p[1]));
  return rows.map((row) => {
    const out: Row = {};
    for (const [k, snake] of pairs) out[k] = row[snake];
    return out;
  });
}

// ---------------------------------------------------------------------------
// Query builder'lari (thenable)
// ---------------------------------------------------------------------------

function selectBuilder(table: unknown, fields?: Record<string, unknown>) {
  const state: { condition?: unknown; limit?: number } = {};
  const exec = (): Row[] => {
    const cond = state.condition ? parseCond(state.condition) : () => true;
    let rows = rowsOf(table).filter(cond);
    if (typeof state.limit === "number") rows = rows.slice(0, state.limit);
    // Fields berilgan bo'lsa — drizzle camelCase kalitlar bilan qaytaradi;
    // berilmagan bo'lsa — butun qator (ham snake_case, ham camelCase kalitlar bilan).
    return project(rows, fields);
  };
  const builder = {
    from() {
      return builder;
    },
    where(condition: unknown) {
      state.condition = condition;
      return builder;
    },
    limit(n: number) {
      state.limit = n;
      return builder;
    },
    orderBy() {
      return builder;
    },
    then(resolve: (v: Row[]) => unknown, reject?: (e: unknown) => unknown) {
      try {
        return Promise.resolve(exec()).then(resolve, reject);
      } catch (e) {
        return Promise.reject(e).then(resolve, reject);
      }
    },
  };
  return builder;
}

function insertBuilder(table: unknown) {
  let inserted: Row[] = [];
  const builder = {
    values(values: Row | Row[]) {
      const list = Array.isArray(values) ? values : [values];
      inserted = list.map((raw) => {
        const row = normalizeValues(table, raw);
        if (!row.id) row.id = nextId++;
        // Postgres ustun standart qiymatlari (stub ularni o'zi qo'ymaydi).
        if (tableName(table) === "user_accounts") {
          if (!row.created_at) row.created_at = new Date();
          if (!row.updated_at) row.updated_at = new Date();
          if (!row.role) row.role = "teacher";
          if (!row.activation_only) row.activation_only = "yes";
        }
        rowsOf(table).push(row);
        return row;
      });
      return builder;
    },
    onConflictDoNothing() {
      return builder;
    },
    returning(fields?: Record<string, unknown>) {
      return Promise.resolve(project(inserted, fields));
    },
    then(resolve: (v: Row[]) => unknown, reject?: (e: unknown) => unknown) {
      return Promise.resolve(inserted).then(resolve, reject);
    },
  };
  return builder;
}

function updateBuilder(table: unknown) {
  const state: { values?: Row; condition?: unknown } = {};
  const exec = (): Row[] => {
    const cond = state.condition ? parseCond(state.condition) : () => true;
    const updated: Row[] = [];
    for (const row of rowsOf(table)) {
      if (!cond(row)) continue;
      Object.assign(row, normalizeValues(table, state.values ?? {}));
      updated.push(row);
    }
    return updated;
  };
  const builder = {
    set(values: Row) {
      state.values = values;
      return builder;
    },
    where(condition: unknown) {
      state.condition = condition;
      return builder;
    },
    returning(fields?: Record<string, unknown>) {
      return Promise.resolve(project(exec(), fields));
    },
    then(resolve: (v: Row[]) => unknown, reject?: (e: unknown) => unknown) {
      return Promise.resolve(project(exec())).then(resolve, reject);
    },
  };
  return builder;
}

function deleteBuilder(table: unknown) {
  const state: { condition?: unknown } = {};
  const exec = (): Row[] => {
    const cond = state.condition ? parseCond(state.condition) : () => false;
    const rows = rowsOf(table);
    const deleted: Row[] = [];
    for (let i = rows.length - 1; i >= 0; i--) {
      if (cond(rows[i])) deleted.push(...rows.splice(i, 1));
    }
    return deleted;
  };
  const builder = {
    where(condition: unknown) {
      state.condition = condition;
      return builder;
    },
    returning() {
      return Promise.resolve(exec());
    },
    then(resolve: (v: Row[]) => unknown, reject?: (e: unknown) => unknown) {
      return Promise.resolve(exec()).then(resolve, reject);
    },
  };
  return builder;
}

// select(fields) — natija kalitlari camelCase bo'lishi uchun teskari xarita.
export function camelCaseRows(table: unknown, rows: Row[]): Row[] {
  const map = keyToSnake(table);
  const rev = new Map([...map.entries()].map(([k, v]) => [v, k]));
  return rows.map((row) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(row)) out[rev.get(k) ?? k] = v;
    return out;
  });
}

// 🗄 Sxema migratsiyasi uchun: `db.execute(sql`…`)` stub'i.
// Haqiqiy Drizzle `sql.raw()` va `sql`…`` ni Query obyekti deb qaytaradi —
// shu yerda ularning matnini ajratib olamiz va jadval yaratilgan deb belgilaymiz.
type SqlLike = { queryChunks?: unknown[]; sql?: string; rawQuery?: unknown };

function sqlText(q: unknown): string {
  const o = q as SqlLike;
  if (typeof o?.sql === "string") return o.sql;
  // drizzle sql`` — queryChunks ichida StringChunk { value: [...] } bo'ladi
  const chunks = o?.queryChunks;
  if (Array.isArray(chunks)) {
    return chunks
      .map((c) => {
        const ch = c as { value?: unknown };
        if (Array.isArray(ch?.value)) return ch.value.join("");
        if (typeof ch?.value === "string") return ch.value;
        return "";
      })
      .join("");
  }
  return String(q);
}

export const executedSql: string[] = [];

export const db = {
  select: (fields?: Record<string, unknown>) => ({
    from: (table: unknown) => selectBuilder(table, fields),
  }),
  insert: (table: unknown) => insertBuilder(table),
  update: (table: unknown) => updateBuilder(table),
  delete: (table: unknown) => deleteBuilder(table),
  // Migratsiya statementlari — muvaffaqiyatli bajarilgan deb hisoblanadi.
  execute: async (q: unknown) => {
    const text = sqlText(q);
    executedSql.push(text);
    // Tekshiruv so'rovlari haqiqiy natija kutadi
    if (/to_regclass\(\s*'user_accounts'\s*\)/i.test(text)) {
      return { rows: [{ t: "user_accounts" }] };
    }
    if (/information_schema\.columns/i.test(text) && /user_accounts/i.test(text)) {
      return {
        rows: [
          { column_name: "id" },
          { column_name: "login" },
          { column_name: "password_enc" },
          { column_name: "full_name" },
          { column_name: "role" },
          { column_name: "activation_only" },
          { column_name: "emaktab_login" },
          { column_name: "emaktab_password_enc" },
          { column_name: "last_login_at" },
          { column_name: "revoked_at" },
          { column_name: "created_at" },
          { column_name: "updated_at" },
        ],
      };
    }
    if (/information_schema\.columns/i.test(text)) {
      return { rows: [{ column_name: "id" }] };
    }
    return { rows: [] };
  },
};

export async function logError(): Promise<void> {}
export async function logEvent(): Promise<void> {}
