// 「開立本月租金單」只開租約期內、要收租嘅單 API 測試（空資料庫、OWNER_USERNAME=boss OWNER_PASSWORD=BossPass!2026 嘅 server）：node scripts/rent-generate-test.mjs
const ORIGIN = "http://localhost:3200";
const B = ORIGIN + "/api/trpc/";
let pass = 0, fail = 0;
const ck = (l, c, d) => { c ? pass++ : fail++; console.log(`  ${c ? "✓" : "✗"} ${l}${c ? "" : "  → " + JSON.stringify(d).slice(0, 500)}`); };
function client() { let cookie = ""; return async (p, input, get) => {
  const url = B + p + (get ? `?input=${encodeURIComponent(JSON.stringify({ json: input }))}` : "");
  const r = await fetch(url, { method: get ? "GET" : "POST", headers: { "content-type": "application/json", cookie }, body: get ? undefined : JSON.stringify({ json: input ?? null }) });
  for (const c of r.headers.getSetCookie()) if (c.startsWith("gridbox_sid=")) cookie = c.split(";")[0];
  const j = await r.json(); return j.error ? { err: j.error.json.message, code: j.error.json.data?.code } : j.result.data.json; }; }

const boss = client();
await boss("account.login", { username: "boss", password: "BossPass!2026" });
const grids = await boss("shop.admin.listGrids", undefined, true);
const gid = (code) => grids.find((g) => g.code === code).id;
const idOf = (r) => r.id ?? r;
const tid = await boss("shop.admin.createTenant", { name: "陳小姐" });
// L1：03-03 → 08-31，免租 84 日（3、4 月整月免租）
const l1 = idOf(await boss("shop.admin.createLease", { gridId: gid("001"), tenantId: tid, startDate: "2026-03-03", endDate: "2026-08-31", rentFreeDays: 84, monthlyRent: 500, deposit: 500 }));
// L2：06-01 先開始，冇免租
const l2 = idOf(await boss("shop.admin.createLease", { gridId: gid("002"), tenantId: tid, startDate: "2026-06-01", endDate: "2027-05-31", rentFreeDays: 0, monthlyRent: 300, deposit: 300 }));
// L3：已完結嘅租約，永遠唔開單
const l3 = idOf(await boss("shop.admin.createLease", { gridId: gid("003"), tenantId: tid, startDate: "2026-01-01", endDate: "2026-12-31", rentFreeDays: 0, monthlyRent: 200, deposit: 200 }));
await boss("shop.admin.endLease", { id: l3 });
const rentOf = async (month) => (await boss("shop.admin.listRent", { month }, true)).filter((r) => r.type === "rent");

const may = await boss("shop.admin.generateMonthRent", { month: "2026-05" });
ck("5 月：只幫 L1 開單（L2 未開始），回報 1 張租約期外", may.created === 1 && may.outside === 1 && may.free === 0 && may.skipped === 0, may);
const mayRows = await rentOf("2026-05");
ck("5 月租金單只有 L1、金額 = 月租 $500", mayRows.length === 1 && mayRows[0].leaseId === l1 && Number(mayRows[0].amount) === 500, mayRows);

const mar = await boss("shop.admin.generateMonthRent", { month: "2026-03" });
ck("3 月：L1 整月免租唔開、L2 期外唔開 → 0 張", mar.created === 0 && mar.free === 1 && mar.outside === 1, mar);
ck("3 月冇租金單", (await rentOf("2026-03")).length === 0, await rentOf("2026-03"));

const jun = await boss("shop.admin.generateMonthRent", { month: "2026-06" });
ck("6 月：L1、L2 都要收 → 開 2 張", jun.created === 2 && jun.outside === 0 && jun.free === 0, jun);
const again = await boss("shop.admin.generateMonthRent", { month: "2026-06" });
ck("再撳一次：已存在嘅略過，唔會重複開", again.created === 0 && again.skipped === 2, again);

const sep = await boss("shop.admin.generateMonthRent", { month: "2026-09" });
ck("9 月：L1 已經完咗（期外），只開 L2", sep.created === 1 && sep.outside === 1 && (await rentOf("2026-09"))[0]?.leaseId === l2, sep);
ck("已完結嘅租約（L3）從來冇開過單", !(await boss("shop.admin.listRent", {}, true)).some((r) => r.leaseId === l3), null);

const ov = await boss("shop.admin.leaseRentOverview", undefined, true);
ck("租約管理冇任何「租約期外嘅租金單」", ov.items.every((i) => i.summary.outsideRecords === 0), ov.items.map((i) => i.summary.outsideRecords));
ck("月份格式錯 → BAD_REQUEST", (await boss("shop.admin.generateMonthRent", { month: "2026-6" })).code === "BAD_REQUEST", null);

console.log(`  → ${pass} 通過 / ${fail} 失敗`);
process.exit(fail ? 1 : 0);
