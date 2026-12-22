/**
 * 每月轉賬 API 整合測試：直接叫 router，用記憶體資料庫。
 * DATABASE_URL 一定要喺 import server 程式之前清空，否則有 .env 嘅機會連去正式資料庫。
 */
import { beforeAll, describe, expect, test } from "vitest";
import { randomBytes } from "node:crypto";
import type { User } from "@db/schema";
import type { AppRouter } from "./router";
import { hkDateOf, hkMonthOf } from "@contracts/leaseRent";

Object.assign(process.env, {
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  SESSION_SECRET: randomBytes(32).toString("hex"),
  OWNER_USERNAME: "boss",
  OWNER_PASSWORD: randomBytes(12).toString("hex"),
  DEMO_MODE: "false",
});

type Caller = ReturnType<AppRouter["createCaller"]>;

const MONTH = "2026-10";
const today = hkDateOf(new Date());

let as: (user?: Partial<User>) => Caller;
let boss: Caller;
let gridCodes: { id: number; code: string }[] = [];
let used = 0;

/** 開一個新租戶，帶一份蓋住 2026 年嘅租約（每次用唔同格仔） */
async function newTenant(name: string) {
  const grid = gridCodes[used++];
  const tenantId = await boss.shop.admin.createTenant({ name });
  await boss.shop.admin.createLease({ gridId: grid.id, tenantId, startDate: "2026-01-01", endDate: "2027-12-31", rentFreeDays: 0, monthlyRent: 500, deposit: 500 });
  const sell = (saleDate: string, unitPrice: number, quantity = 1) => boss.shop.admin.createSale({ gridId: grid.id, productName: "貨", quantity, unitPrice, saleDate });
  const row = async (month = MONTH) => (await boss.shop.admin.listPayouts()).rows.find((r) => r.tenantId === tenantId && r.month === month);
  return { tenantId, grid, sell, row };
}

const codeOf = (p: Promise<unknown>) => p.then(() => "OK", (e: { code?: string }) => e.code);

beforeAll(async () => {
  const connection = await import("./queries/connection");
  await connection.initDb();
  if (connection.dbDriver !== "pglite") throw new Error("測試只可以用記憶體資料庫");
  await (await import("./bootstrap")).ensureDb();
  const { appRouter } = await import("./router");
  as = (user) => appRouter.createCaller({ req: new Request("http://localhost"), resHeaders: new Headers(), user: user as User | undefined });
  const { findUserByUnionId } = await import("./queries/users");
  const owner = await findUserByUnionId("local:boss");
  boss = as(owner ?? undefined);
  gridCodes = await boss.shop.admin.listGrids();
}, 30_000);

describe("listPayouts", () => {
  test("按租戶同月份加總，月頭月尾都計，店舖直銷唔計", async () => {
    const t = await newTenant("加總");
    await t.sell("2026-10-01", 100, 2);
    await t.sell("2026-10-31", 50.5);
    await t.sell("2026-11-01", 999);
    await boss.shop.admin.createSale({ productName: "直銷", quantity: 1, unitPrice: 10, saleDate: "2026-10-10" });

    expect(await t.row()).toMatchObject({ tenantName: "加總", salesTotal: 250.5, salesCount: 2, paid: null });
    expect(await t.row("2026-11")).toMatchObject({ salesTotal: 999 });
  });

  test("隱藏咗嘅銷售照計（同月結單一致）", async () => {
    const t = await newTenant("隱藏");
    const id = await t.sell("2026-10-05", 80);
    await boss.shop.admin.updateSale({ id: id as number, hidden: true });

    expect(await t.row()).toMatchObject({ salesTotal: 80 });
  });

  test("有格仔但冇對應租約嘅銷售，會按月份另外列出", async () => {
    const { getDb } = await import("./queries/connection");
    const { sales } = await import("@db/schema");
    await getDb().insert(sales).values({ gridId: gridCodes.at(-1)!.id, tenantId: null, saleDate: "2026-09-09", productName: "未對應", quantity: 1, unitPrice: "35.00", totalAmount: "35.00" });

    expect((await boss.shop.admin.listPayouts()).unassigned).toContainEqual({ month: "2026-09", count: 1, amount: 35 });
  });
});

describe("markPayoutPaid / markPayoutUnpaid", () => {
  test("記錄已轉賬，再改回未轉賬", async () => {
    const t = await newTenant("來回");
    await t.sell("2026-10-05", 120);

    await boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 120, paidAt: "2026-11-03" });
    expect((await t.row())?.paid).toEqual({ amount: 120, paidAt: "2026-11-03" });

    await boss.shop.admin.markPayoutUnpaid({ tenantId: t.tenantId, month: MONTH });
    expect((await t.row())?.paid).toBeNull();
  });

  test("唔寫日期就用今日（香港時間）", async () => {
    const t = await newTenant("今日");
    await t.sell("2026-10-05", 10);
    await boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 10 });

    expect((await t.row())?.paid?.paidAt).toBe(today);
  });

  test("轉賬後補錄銷售：存低嘅金額唔變，會顯示差額", async () => {
    const t = await newTenant("補錄");
    await t.sell("2026-10-05", 100);
    await boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 100 });
    await t.sell("2026-10-06", 30);

    expect(await t.row()).toMatchObject({ salesTotal: 130, paid: { amount: 100 }, changeSincePaid: 30 });
  });

  test("畫面見到嘅金額已經過時，就唔會記錄", async () => {
    const t = await newTenant("過時");
    await t.sell("2026-10-05", 100);
    await t.sell("2026-10-06", 30);

    expect(await codeOf(boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 100 }))).toBe("CONFLICT");
    expect((await t.row())?.paid).toBeNull();
  });

  test("兩個視窗同時撳，只會記錄一次", async () => {
    const t = await newTenant("同時");
    await t.sell("2026-10-05", 100);
    const mark = () => codeOf(boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 100 }));

    expect((await Promise.all([mark(), mark()])).sort()).toEqual(["CONFLICT", "OK"]);
  });

  test("冇銷售、未到嘅月份、將來日期、格式錯都會拒絕", async () => {
    const t = await newTenant("錯誤");
    await t.sell("2026-10-05", 100);
    const mark = (input: { month?: string; expectedAmount?: number; paidAt?: string; tenantId?: number }) =>
      codeOf(boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 100, ...input }));

    expect(await mark({ month: "2026-01", expectedAmount: 0 })).toBe("BAD_REQUEST");
    expect(await mark({ month: "2099-01" })).toBe("BAD_REQUEST");
    expect(await mark({ month: "2026-13" })).toBe("BAD_REQUEST");
    expect(await mark({ paidAt: "2099-01-01" })).toBe("BAD_REQUEST");
    expect(await mark({ paidAt: "2026-02-31" })).toBe("BAD_REQUEST");
    expect(await mark({ tenantId: 99999 })).toBe("NOT_FOUND");
    expect(await codeOf(boss.shop.admin.markPayoutUnpaid({ tenantId: t.tenantId, month: MONTH }))).toBe("NOT_FOUND");
  });

  test("本月都可以記錄", async () => {
    const t = await newTenant("本月");
    await t.sell(today, 60);
    await boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: hkMonthOf(new Date()), expectedAmount: 60 });

    expect((await t.row(hkMonthOf(new Date())))?.paid?.amount).toBe(60);
  });
});

test("清除示範資料時，示範租戶嘅轉賬記錄都會一齊清走", async () => {
  const { clearDemoBusiness, DEMO_PREFIX } = await import("../db/seed-lib");
  const { getDb } = await import("./queries/connection");
  const t = await newTenant(`${DEMO_PREFIX}轉賬`);
  await t.sell("2026-10-05", 100);
  await boss.shop.admin.markPayoutPaid({ tenantId: t.tenantId, month: MONTH, expectedAmount: 100 });

  expect(await clearDemoBusiness(getDb())).toBe(1);
  expect(await t.row()).toBeUndefined();
});

test("只有店主可以睇同改", async () => {
  const calls = (c: Caller) =>
    Promise.all([
      codeOf(c.shop.admin.listPayouts()),
      codeOf(c.shop.admin.markPayoutPaid({ tenantId: 1, month: MONTH, expectedAmount: 1 })),
      codeOf(c.shop.admin.markPayoutUnpaid({ tenantId: 1, month: MONTH })),
    ]);

  expect(await calls(as())).toEqual(Array(3).fill("UNAUTHORIZED"));
  expect(await calls(as({ id: 901, role: "staff" }))).toEqual(Array(3).fill("FORBIDDEN"));
  expect(await calls(as({ id: 902, role: "user" }))).toEqual(Array(3).fill("FORBIDDEN"));
});
