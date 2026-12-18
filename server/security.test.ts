/**
 * 保安同資料完整性整合測試：直接打 Hono app，用記憶體資料庫。
 * DATABASE_URL 一定要喺 import app 之前清空，否則有 .env 嘅機會連去正式資料庫。
 */
import { beforeAll, describe, expect, test } from "vitest";
import { randomBytes } from "node:crypto";
import { MAX_BATCH_SIZE } from "@contracts/constants";

const OWNER = { username: "boss", password: randomBytes(12).toString("hex") };
Object.assign(process.env, {
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  SESSION_SECRET: randomBytes(32).toString("hex"),
  OWNER_USERNAME: OWNER.username,
  OWNER_PASSWORD: OWNER.password,
  DEMO_MODE: "false",
});

type Reply = { data?: unknown; code?: string; message?: string };
type Envelope = { result?: { data: { json: unknown } }; error?: { json: { message: string; data: { code: string } } } };
type Send = (url: string, init: RequestInit) => Promise<Response>;

const BASE = "http://localhost/api/trpc/";
const IMPORT_BATCH = 200;
/** Postgres 文字欄唔收 NUL 字元，用嚟製造「寫到一半先失敗」 */
const DB_REJECTS = "壞貨名\u0000";

let send: Send;
let boss: Client;
let seq = 0;

const unwrap = (e: Envelope): Reply => (e.error ? { code: e.error.json.data.code, message: e.error.json.message } : { data: e.result?.data.json });
const secret = () => randomBytes(8).toString("hex");
const uniqueName = (prefix: string) => `${prefix}${++seq}`;

class Client {
  cookie = "";
  readonly ip: string;
  constructor(ip = `10.0.0.${++seq}`) {
    this.ip = ip;
  }
  private headers() {
    return { "content-type": "application/json", cookie: this.cookie, "x-forwarded-for": this.ip };
  }
  async query(path: string, input?: unknown): Promise<Reply> {
    const res = await send(`${BASE}${path}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`, { headers: this.headers() });
    return unwrap((await res.json()) as Envelope);
  }
  async mutate(path: string, input?: unknown): Promise<Reply> {
    const res = await send(BASE + path, { method: "POST", headers: this.headers(), body: JSON.stringify({ json: input ?? null }) });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("gridbox_sid="));
    if (cookie) this.cookie = cookie.split(";")[0];
    return unwrap((await res.json()) as Envelope);
  }
  async loginBatch(username: string, passwords: string[]): Promise<{ status: number; replies: Reply[] }> {
    const body = Object.fromEntries(passwords.map((password, i) => [i, { json: { username, password } }]));
    const res = await send(`${BASE}${passwords.map(() => "account.login").join(",")}?batch=1`, { method: "POST", headers: this.headers(), body: JSON.stringify(body) });
    const json = (await res.json()) as Envelope | Envelope[];
    return { status: res.status, replies: [json].flat().map(unwrap) };
  }
}

/** 用一張舊 cookie 睇下仲算唔算登入 */
async function isLoggedIn(cookie: string): Promise<boolean> {
  const probe = new Client();
  probe.cookie = cookie;
  return (await probe.query("auth.me")).code !== "UNAUTHORIZED";
}

async function createAccount(role: "staff" | "user") {
  const account = { username: uniqueName(role), password: secret() };
  const { data } = await boss.mutate("account.createAccount", { ...account, name: "測試", role });
  return { ...account, id: (data as { id: number }).id };
}

async function login(account: { username: string; password: string }) {
  const client = new Client();
  const reply = await client.mutate("account.login", { username: account.username, password: account.password });
  expect(reply.code).toBeUndefined();
  return client;
}

beforeAll(async () => {
  const { app } = await import("./app");
  send = async (url, init) => app.fetch(new Request(url, init));
  boss = new Client();
  await boss.mutate("account.login", OWNER);
  const { dbDriver } = await import("./queries/connection");
  if (dbDriver !== "pglite") throw new Error("測試只可以用記憶體資料庫");
}, 30_000);

describe("登入次數限制", () => {
  test("一個請求夾好多次登入，都只會驗頭 8 次", async () => {
    const account = await createAccount("user");
    const guesses = [...Array.from({ length: MAX_BATCH_SIZE - 1 }, (_, i) => `guess${i}`), account.password];
    const { replies } = await new Client().loginBatch(account.username, guesses);
    expect(replies.filter((r) => r.code === "UNAUTHORIZED")).toHaveLength(8);
    expect(replies.filter((r) => r.code === "TOO_MANY_REQUESTS")).toHaveLength(MAX_BATCH_SIZE - 8);
  });

  test("同時送出多個請求，都只會驗頭 8 次", async () => {
    const account = await createAccount("user");
    const ip = "10.1.1.1";
    const replies = await Promise.all(Array.from({ length: 30 }, (_, i) => new Client(ip).mutate("account.login", { username: account.username, password: `guess${i}` })));
    expect(replies.filter((r) => r.code === "UNAUTHORIZED")).toHaveLength(8);
  });

  test("夾太多操作嘅請求會被拒絕", async () => {
    const { status } = await new Client().loginBatch("nobody", Array.from({ length: MAX_BATCH_SIZE + 1 }, () => "x"));
    expect(status).toBe(400);
  });

  test("錯幾次之後啱返，次數清零", async () => {
    const account = await createAccount("user");
    const client = new Client();
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 7; i++) await client.mutate("account.login", { username: account.username, password: "wrong" });
      expect((await client.mutate("account.login", account)).code).toBeUndefined();
    }
  });

  test("改密碼估舊密碼，同時送都只會驗頭 8 次", async () => {
    const client = await login(await createAccount("user"));
    const replies = await Promise.all(Array.from({ length: 20 }, (_, i) => client.mutate("account.changePassword", { currentPassword: `guess${i}`, newPassword: secret() })));
    expect(replies.filter((r) => r.code === "BAD_REQUEST")).toHaveLength(8);
    expect(replies.filter((r) => r.code === "TOO_MANY_REQUESTS")).toHaveLength(12);
  });
});

describe("舊登入作廢", () => {
  test("登出之後，舊 cookie 唔可以再用", async () => {
    const client = await login(await createAccount("staff"));
    const oldCookie = client.cookie;
    expect(await isLoggedIn(oldCookie)).toBe(true);
    await client.mutate("auth.logout");
    expect(await isLoggedIn(oldCookie)).toBe(false);
  });

  test("自己改密碼：其他裝置登出，自己保持登入", async () => {
    const account = await createAccount("user");
    const phone = await login(account);
    const laptop = await login(account);
    const reply = await laptop.mutate("account.changePassword", { currentPassword: account.password, newPassword: secret() });
    expect(reply.code).toBeUndefined();
    expect(await isLoggedIn(phone.cookie)).toBe(false);
    expect(await isLoggedIn(laptop.cookie)).toBe(true);
  });

  test("店主重設密碼：對方即刻登出，新密碼登入到", async () => {
    const account = await createAccount("staff");
    const client = await login(account);
    const password = secret();
    await boss.mutate("account.resetPassword", { userId: account.id, password });
    expect(await isLoggedIn(client.cookie)).toBe(false);
    await login({ ...account, password });
  });

  test("用 owner:create 重設店主密碼，都會令舊登入失效", async () => {
    const { getDb } = await import("./queries/connection");
    const { upsertOwner } = await import("../db/seed-lib");
    const owner = { username: uniqueName("owner"), password: secret(), name: "店主二" };
    await upsertOwner(getDb(), owner, true);
    const client = await login(owner);
    await upsertOwner(getDb(), { ...owner, password: secret() }, true);
    expect(await isLoggedIn(client.cookie)).toBe(false);
  });

  test("冇版本號嘅舊式 token 唔收", async () => {
    const { SignJWT } = await import("jose");
    const key = new TextEncoder().encode(process.env.SESSION_SECRET);
    const token = await new SignJWT({ unionId: `local:${OWNER.username}` }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(key);
    expect(await isLoggedIn(`gridbox_sid=${token}`)).toBe(false);
  });

  test("一部機登出唔影響其他戶口", async () => {
    const a = await login(await createAccount("staff"));
    const b = await login(await createAccount("staff"));
    await a.mutate("auth.logout");
    expect(await isLoggedIn(b.cookie)).toBe(true);
  });

  test("auth.me 唔會送出密碼雜湊同登入版本", async () => {
    const { data } = await boss.query("auth.me");
    expect(data).not.toHaveProperty("passwordHash");
    expect(data).not.toHaveProperty("sessionVersion");
  });
});

describe("租戶睇唔到內部備註", () => {
  const NOTE = "內部備註-唔好俾租戶睇";

  test("myTenantProfile、mySummary、mySales 都冇備註", async () => {
    const account = await createAccount("user");
    const tenantId = (await boss.mutate("shop.admin.createTenant", { name: "陳小姐", note: NOTE })).data as number;
    await boss.mutate("shop.admin.updateTenant", { id: tenantId, userId: account.id });
    const grids = (await boss.query("shop.admin.listGrids")).data as { id: number; code: string }[];
    const gridId = grids.find((g) => g.code === "001")!.id;
    await boss.mutate("shop.admin.createLease", { gridId, tenantId, startDate: "2026-01-01", endDate: "2027-12-31", rentFreeDays: 0, monthlyRent: 500, deposit: 500, note: NOTE });
    await boss.mutate("shop.admin.createSale", { gridId, saleDate: "2026-12-01", productName: "髮夾", quantity: 1, unitPrice: 50, note: NOTE });

    const client = await login(account);
    const profile = (await client.query("shop.myTenantProfile")).data;
    const summary = (await client.query("shop.mySummary")).data as { tenant: unknown; stats: { totalQty: number } };
    const sales = (await client.query("shop.mySales", {})).data as { productName: string }[];

    expect(profile).toMatchObject({ id: tenantId, name: "陳小姐" });
    expect(summary.stats.totalQty).toBe(1);
    expect(sales.map((s) => s.productName)).toEqual(["髮夾"]);
    expect(JSON.stringify([profile, summary, sales])).not.toContain(NOTE);
    for (const key of ["note", "userId", "analyticsApprovedBy"]) {
      expect(profile).not.toHaveProperty(key);
      expect(summary.tenant).not.toHaveProperty(key);
    }
  });
});

describe("匯入銷售：一係全部入，一係全部唔入", () => {
  const countSales = async (productName: string) => {
    const { data } = await boss.query("shop.admin.listSales", { from: "2026-11-01", to: "2026-11-30" });
    return (data as { productName: string }[]).filter((s) => s.productName === productName).length;
  };
  const rows = (name: string, count: number) =>
    Array.from({ length: count }, () => ({ saleDate: "2026-11-02", gridCode: "", productName: name, quantity: "1", unitPrice: "10" }));
  const posFile = (names: string[], start: string) =>
    [`商品銷售_明細 日期 ${start} 10-00-00至2026-11-30 10-00-00`, `記錄數 ${names.length}`, "行號,商品編號,商品名稱,規格,數量,銷售金額,商品分類", ...names.map((n, i) => `${i + 1},P${i},${n},-,1,10,雜貨`)].join("\n");

  test("標準 CSV：有一行唔啱就全部唔入，改好再匯入冇重複", async () => {
    const name = uniqueName("標準");
    const good = rows(name, 2);
    const bad = await boss.mutate("shop.admin.importSales", { rows: [...good, { ...good[0], quantity: "99999999999" }] });
    expect(bad.data).toMatchObject({ inserted: 0, errors: [{ row: 4 }] });
    expect(await countSales(name)).toBe(0);

    const fixed = await boss.mutate("shop.admin.importSales", { rows: [...good, good[0]] });
    expect(fixed.data).toMatchObject({ inserted: 3, directCount: 3, errors: [] });
    expect(await countSales(name)).toBe(3);
  });

  test("標準 CSV：資料庫中途拒絕，之前嗰批都要取消", async () => {
    const name = uniqueName("中途");
    const reply = await boss.mutate("shop.admin.importSales", { rows: [...rows(name, IMPORT_BATCH), ...rows(DB_REJECTS, 1)] });
    expect(reply.code).toBe("INTERNAL_SERVER_ERROR");
    expect(await countSales(name)).toBe(0);
  });

  test("POS 檔：資料庫中途拒絕，之前嗰批都要取消，而且可以再匯入", async () => {
    const name = uniqueName("收銀");
    const names = Array.from({ length: IMPORT_BATCH }, () => name);
    const failed = await boss.mutate("shop.admin.importPosSales", { saleDate: "2026-11-03", csvText: posFile([...names, DB_REJECTS], "2026-11-01") });
    expect(failed.code).toBe("INTERNAL_SERVER_ERROR");
    expect(await countSales(name)).toBe(0);

    const retry = await boss.mutate("shop.admin.importPosSales", { saleDate: "2026-11-03", csvText: posFile(names, "2026-11-01") });
    expect(retry.data).toMatchObject({ inserted: IMPORT_BATCH });
    expect(await countSales(name)).toBe(IMPORT_BATCH);
  });

  test("POS 檔：數量太大喺預覽已經指出嗰行", async () => {
    const csvText = posFile(["正常貨"], "2026-10-01").replace(",-,1,10,", ",-,99999999999,10,");
    const { data } = await boss.mutate("shop.admin.importPosSales", { saleDate: "2026-11-03", csvText, dryRun: true });
    expect(data).toMatchObject({ count: 0, errors: [{ message: expect.stringMatching(/數量太大/) }] });
  });
});
