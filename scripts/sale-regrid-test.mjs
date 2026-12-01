// 銷售記錄「修改」可以改格仔，改完即刻計入／移出該格租戶嘅租客頁面 API 測試（空資料庫、OWNER_USERNAME=boss OWNER_PASSWORD=BossPass!2026 嘅 server）：node scripts/sale-regrid-test.mjs
const ORIGIN = "http://localhost:3200";
const B = ORIGIN + "/api/trpc/";
let pass = 0, fail = 0;
const ck = (l, c, d) => { c ? pass++ : fail++; console.log(`  ${c ? "✓" : "✗"} ${l}${c ? "" : "  → " + JSON.stringify(d).slice(0, 500)}`); };
function client() { let cookie = ""; return async (p, input, get) => {
  const url = B + p + (get ? `?input=${encodeURIComponent(JSON.stringify({ json: input }))}` : "");
  const r = await fetch(url, { method: get ? "GET" : "POST", headers: { "content-type": "application/json", cookie }, body: get ? undefined : JSON.stringify({ json: input ?? null }) });
  for (const c of r.headers.getSetCookie()) if (c.startsWith("gridbox_sid=")) cookie = c.split(";")[0];
  const j = await r.json(); return j.error ? { err: j.error.json.message, code: j.error.json.data?.code } : j.result.data.json; }; }

const boss = client(), tenant = client(), staff = client();
await boss("account.login", { username: "boss", password: "BossPass!2026" });
const grids = await boss("shop.admin.listGrids", undefined, true);
const gid = (code) => grids.find((g) => g.code === code).id;
const idOf = (r) => r.id ?? r;
const tid = await boss("shop.admin.createTenant", { name: "陳小姐" });
const acc = await boss("account.createAccount", { username: "may", password: "start123", name: "May", role: "user" });
await boss("shop.admin.updateTenant", { id: tid, userId: acc.id });
await boss("shop.admin.createLease", { gridId: gid("003"), tenantId: tid, startDate: "2026-03-03", endDate: "2027-02-28", rentFreeDays: 0, monthlyRent: 500, deposit: 500 });
// 已完結租約：格仔 002 喺 2026-01～02 租咗畀另一個租戶
const tidB = await boss("shop.admin.createTenant", { name: "李生" });
const lB = idOf(await boss("shop.admin.createLease", { gridId: gid("002"), tenantId: tidB, startDate: "2026-01-01", endDate: "2026-02-28", rentFreeDays: 0, monthlyRent: 300, deposit: 300 }));
await boss("shop.admin.endLease", { id: lB });

await tenant("account.login", { username: "may", password: "start123" });
const myNames = async () => (await tenant("shop.myItems", {}, true)).items.map((i) => i.name);
const row = async (id) => (await boss("shop.admin.listSales", {}, true)).find((r) => r.id === idOf(id));

// POS 匯入時分類唔係「NN格」→ 變咗店舖直銷（相入面嘅情況）
const direct = idOf(await boss("shop.admin.createSale", { gridId: null, productName: "PKM散M4", quantity: 1, unitPrice: 30, saleDate: "2026-11-30", note: "編號 10356 · 分類 old" }));
const original = await row(direct);
ck("改之前：直銷，租客頁面冇呢件", (await row(direct)).gridCode === null && !(await myNames()).includes("PKM散M4"), await row(direct));

const r1 = await boss("shop.admin.updateSale", { id: direct, gridId: gid("003") });
const a1 = await row(direct);
ck("改做格仔 003 → 自動計入陳小姐（回傳 tenantName）", r1.ok === true && r1.tenantName === "陳小姐" && a1.gridCode === "003" && a1.tenantName === "陳小姐", [r1, a1]);
ck("租客頁面即刻見到 PKM散M4", (await myNames()).includes("PKM散M4"), await myNames());
ck("改格仔唔會郁其他欄位（貨品、金額、備註）", a1.productName === "PKM散M4" && Number(a1.totalAmount) === 30 && a1.note === original.note, a1);

const r2 = await boss("shop.admin.updateSale", { id: direct, gridId: gid("004") });
const a2 = await row(direct);
ck("改去冇租約嘅格仔 004 → 記喺格仔、未計入租戶", r2.ok === true && r2.tenantName === null && a2.gridCode === "004" && a2.tenantName === null, [r2, a2]);
ck("租客頁面唔再見到", !(await myNames()).includes("PKM散M4"), await myNames());

await boss("shop.admin.updateSale", { id: direct, gridId: gid("003"), hidden: true });
ck("可以同時改格仔 + 隱藏", (await row(direct)).gridCode === "003" && (await row(direct)).hidden === true && !(await myNames()).includes("PKM散M4"), await row(direct));
const r3 = await boss("shop.admin.updateSale", { id: direct, gridId: null });
const a3 = await row(direct);
ck("改返做直銷 → 冇格仔、冇租戶、取消隱藏（直銷冇隱藏）", r3.ok === true && a3.gridCode === null && a3.tenantName === null && a3.hidden === false, a3);

// 日期唔喺任何租約期 → 唔計入租戶
const early = idOf(await boss("shop.admin.createSale", { gridId: null, productName: "二月貨", quantity: 1, unitPrice: 10, saleDate: "2026-02-10" }));
await boss("shop.admin.updateSale", { id: early, gridId: gid("003") });
ck("銷售日期早過租約開始 → 格仔 003、未計入租戶", (await row(early)).gridCode === "003" && (await row(early)).tenantName === null, await row(early));
await boss("shop.admin.updateSale", { id: early, saleDate: "2026-03-10" });
ck("之後將日期改入租約期 → 自動計入陳小姐", (await row(early)).tenantName === "陳小姐" && (await myNames()).includes("二月貨"), await row(early));

// 已完結租約都照計（同 POS 自動配對一致）
await boss("shop.admin.updateSale", { id: early, gridId: gid("002"), saleDate: "2026-02-15" });
ck("改去格仔 002、日期喺已完結租約期內 → 計入李生", (await row(early)).gridCode === "002" && (await row(early)).tenantName === "李生", await row(early));

const before = await row(direct);
const bad = await boss("shop.admin.updateSale", { id: direct, gridId: 987654 });
ck("格仔唔存在 → BAD_REQUEST，記錄唔變", bad.code === "BAD_REQUEST" && (await row(direct)).gridCode === before.gridCode, bad);

// 權限
await boss("account.createAccount", { username: "staff7", password: "staff123", name: "店員", role: "staff" });
await staff("account.login", { username: "staff7", password: "staff123" });
const own = idOf(await staff("shop.admin.createSale", { gridId: null, productName: "店員貨", quantity: 1, unitPrice: 5, saleDate: "2026-10-08" }));
const s1 = await staff("shop.admin.updateSale", { id: own, gridId: gid("003") });
ck("店員可以改自己記錄嘅格仔", s1.ok === true && (await row(own)).tenantName === "陳小姐", s1);
ck("店員唔可以改店主嘅記錄", (await staff("shop.admin.updateSale", { id: direct, gridId: gid("003") })).code === "FORBIDDEN", null);
ck("租客唔可以改銷售記錄", ["UNAUTHORIZED", "FORBIDDEN"].includes((await tenant("shop.admin.updateSale", { id: direct, gridId: gid("003") })).code), null);

console.log(`  → ${pass} 通過 / ${fail} 失敗`);
process.exit(fail ? 1 : 0);
