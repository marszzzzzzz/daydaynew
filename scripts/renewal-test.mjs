// 租客「申請續約」（店主逐個開放、批准後開新租約）API 測試（空資料庫、OWNER_USERNAME=boss OWNER_PASSWORD=BossPass!2026 嘅 server）：node scripts/renewal-test.mjs
const ORIGIN = "http://localhost:3200";
const B = ORIGIN + "/api/trpc/";
let pass = 0, fail = 0;
const ck = (l, c, d) => { c ? pass++ : fail++; console.log(`  ${c ? "✓" : "✗"} ${l}${c ? "" : "  → " + JSON.stringify(d).slice(0, 500)}`); };
function client() { let cookie = ""; return async (p, input, get) => {
  const url = B + p + (get ? `?input=${encodeURIComponent(JSON.stringify({ json: input }))}` : "");
  const r = await fetch(url, { method: get ? "GET" : "POST", headers: { "content-type": "application/json", cookie }, body: get ? undefined : JSON.stringify({ json: input ?? null }) });
  for (const c of r.headers.getSetCookie()) if (c.startsWith("gridbox_sid=")) cookie = c.split(";")[0];
  const j = await r.json(); return j.error ? { err: j.error.json.message, code: j.error.json.data?.code } : j.result.data.json; }; }

// 日期按香港今日推算，測試唔會過期
const DAY = 86400000;
const hkToday = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const shift = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const L1_START = shift(hkToday, -270), L1_END = shift(hkToday, 60);
const NEW_START = shift(L1_END, 1), NEW_END = shift(L1_END, 366);

const boss = client(), may = client(), bob = client(), staff = client();
await boss("account.login", { username: "boss", password: "BossPass!2026" });
const grids = await boss("shop.admin.listGrids", undefined, true);
const gid = (code) => grids.find((g) => g.code === code).id;
const idOf = (r) => r.id ?? r;
const mkTenant = async (name, username) => {
  const id = await boss("shop.admin.createTenant", { name });
  const acc = await boss("account.createAccount", { username, password: "start123", name, role: "user" });
  await boss("shop.admin.updateTenant", { id, userId: acc.id });
  return id;
};
const tMay = await mkTenant("陳小姐", "may");
const tBob = await mkTenant("李生", "bob");
const l1 = idOf(await boss("shop.admin.createLease", { gridId: gid("003"), tenantId: tMay, startDate: L1_START, endDate: L1_END, rentFreeDays: 0, monthlyRent: 500, deposit: 800 }));
const lBob = idOf(await boss("shop.admin.createLease", { gridId: gid("004"), tenantId: tBob, startDate: L1_START, endDate: L1_END, rentFreeDays: 0, monthlyRent: 400, deposit: 400 }));
await may("account.login", { username: "may", password: "start123" });
await bob("account.login", { username: "bob", password: "start123" });
await boss("account.createAccount", { username: "staff7", password: "staff123", name: "店員", role: "staff" });
await staff("account.login", { username: "staff7", password: "staff123" });
const mine = () => may("shop.myRenewal", undefined, true);

// ── 未開放 ──
const off = await mine();
ck("未開放：enabled = false、唔列租約", off.enabled === false && off.leases.length === 0, off);
ck("未開放：申請續約 → FORBIDDEN", (await may("shop.requestRenewal", { leaseId: l1 })).code === "FORBIDDEN", null);
ck("listTenants 有 renewalEnabled（預設 false）", (await boss("shop.admin.listTenants", undefined, true)).every((t) => t.renewalEnabled === false), null);

// ── 店主開放 ──
const en = await boss("shop.admin.setTenantRenewal", { id: tMay, enabled: true });
ck("店主開放陳小姐嘅續約申請", en.ok === true && en.enabled === true && (await boss("shop.admin.listTenants", undefined, true)).find((t) => t.id === tMay).renewalEnabled === true, en);
ck("店員唔可以開放（FORBIDDEN）", (await staff("shop.admin.setTenantRenewal", { id: tBob, enabled: true })).code === "FORBIDDEN", null);
const on = await mine();
const card = on.leases[0];
ck("開放後：列出自己嘅租約（格仔 003、完結日、尚餘 60 日、未申請）", on.enabled && on.leases.length === 1 && card.leaseId === l1 && card.gridCode === "003" && card.endDate === L1_END && card.daysLeft === 60 && card.request === null && card.renewedTo === null, on);

// ── 申請 ──
ck("留言太長 → BAD_REQUEST", (await may("shop.requestRenewal", { leaseId: l1, message: "字".repeat(501) })).code === "BAD_REQUEST", null);
ck("唔可以申請人哋嘅租約 → NOT_FOUND", (await may("shop.requestRenewal", { leaseId: lBob })).code === "NOT_FOUND", null);
const r1 = await may("shop.requestRenewal", { leaseId: l1, message: "想續一年" });
ck("申請續約成功", typeof r1.id === "number", r1);
const p1 = (await mine()).leases[0].request;
ck("租客見到「等店主處理」（pending + 留言）", p1.status === "pending" && p1.message === "想續一年", p1);
ck("處理緊再申請 → CONFLICT", (await may("shop.requestRenewal", { leaseId: l1 })).code === "CONFLICT", null);

// ── 取消 + 再申請 ──
ck("李生唔可以取消陳小姐嘅申請 → NOT_FOUND", (await bob("shop.cancelRenewal", { id: r1.id })).code === "NOT_FOUND", null);
ck("租客取消申請", (await may("shop.cancelRenewal", { id: r1.id })).ok === true && (await mine()).leases[0].request.status === "cancelled", (await mine()).leases[0].request);
const r2 = await may("shop.requestRenewal", { leaseId: l1, message: "再申請" });
ck("取消之後可以再申請", typeof r2.id === "number" && (await mine()).leases[0].request.status === "pending", r2);

// ── 店主睇申請 ──
const list = await boss("shop.admin.listRenewals", undefined, true);
const row = list.find((r) => r.id === r2.id);
ck("店主見到申請：租戶、格仔、留言、現有租約條款", row && row.status === "pending" && row.tenantName === "陳小姐" && row.gridCode === "003" && row.message === "再申請" && row.lease.endDate === L1_END && Number(row.lease.monthlyRent) === 500 && Number(row.lease.deposit) === 800, row);
ck("處理緊嘅排最前", list[0].status === "pending", list.map((r) => r.status));
ck("租客唔可以睇店主嘅申請列表", ["UNAUTHORIZED", "FORBIDDEN"].includes((await may("shop.admin.listRenewals", undefined, true)).code), null);

// ── 拒絕 ──
await boss("shop.admin.rejectRenewal", { id: r2.id, reply: "下年唔再租出 003" });
const rej = (await mine()).leases[0].request;
ck("拒絕 → 租客見到「未批」同店主回覆", rej.status === "rejected" && rej.reply === "下年唔再租出 003" && rej.decidedAt, rej);
ck("已拒絕唔可以再批", (await boss("shop.admin.approveRenewal", { id: r2.id, startDate: NEW_START, endDate: NEW_END, monthlyRent: 600, deposit: 800 })).code === "CONFLICT", null);

// ── 批准 ──
const r3 = await may("shop.requestRenewal", { leaseId: l1 });
ck("拒絕之後可以再申請", typeof r3.id === "number", r3);
ck("新租約同舊租約重疊 → CONFLICT", (await boss("shop.admin.approveRenewal", { id: r3.id, startDate: L1_END, endDate: NEW_END, monthlyRent: 600, deposit: 800 })).code === "CONFLICT", null);
ck("結束日期唔遲過開始 → BAD_REQUEST", (await boss("shop.admin.approveRenewal", { id: r3.id, startDate: NEW_START, endDate: NEW_START, monthlyRent: 600, deposit: 800 })).code === "BAD_REQUEST", null);
ck("店員唔可以批（FORBIDDEN）", (await staff("shop.admin.approveRenewal", { id: r3.id, startDate: NEW_START, endDate: NEW_END, monthlyRent: 600, deposit: 800 })).code === "FORBIDDEN", null);
ck("申請仍然係處理緊（失敗嘅批准冇改到狀態）", (await mine()).leases[0].request.status === "pending", (await mine()).leases[0].request);
const ap = await boss("shop.admin.approveRenewal", { id: r3.id, startDate: NEW_START, endDate: NEW_END, monthlyRent: 600, deposit: 800, reply: "已續，月租加到 $600" });
ck("店主批准 → 開新租約", ap.ok === true && typeof ap.leaseId === "number", ap);
const leases = await boss("shop.admin.listLeases", undefined, true);
const nl = leases.find((l) => l.id === ap.leaseId);
ck("新租約：格仔 003、陳小姐、舊租約完結翌日開始、新月租", nl && nl.gridCode === "003" && nl.tenantId === tMay && nl.startDate === NEW_START && nl.endDate === NEW_END && Number(nl.monthlyRent) === 600 && nl.status === "active", nl);
ck("舊租約照舊生效到完結日", leases.find((l) => l.id === l1).status === "active", null);
ck("再批一次 → CONFLICT（唔會開兩份）", (await boss("shop.admin.approveRenewal", { id: r3.id, startDate: NEW_START, endDate: NEW_END, monthlyRent: 600, deposit: 800 })).code === "CONFLICT" && (await boss("shop.admin.listLeases", undefined, true)).length === 3, null);

const after = await mine();
ck("租客見到「已續約至新完結日」，新租約唔另外出一張卡", after.leases.length === 1 && after.leases[0].request.status === "approved" && after.leases[0].renewedTo?.endDate === NEW_END && Number(after.leases[0].renewedTo?.monthlyRent) === 600 && after.leases[0].request.reply === "已續，月租加到 $600", after);
ck("已續約嘅租約唔可以再申請 → CONFLICT", (await may("shop.requestRenewal", { leaseId: l1 })).code === "CONFLICT", null);
ck("租客頁面格仔唔會重複（只係 003）", JSON.stringify((await may("shop.myItems", {}, true)).grids) === '["003"]', (await may("shop.myItems", {}, true)).grids);

// ── 一個格仔兩份前後腳嘅租約 ──
ck("同一格仔再開重疊租約 → CONFLICT", (await boss("shop.admin.createLease", { gridId: gid("003"), tenantId: tBob, startDate: shift(NEW_END, -10), endDate: shift(NEW_END, 100), rentFreeDays: 0, monthlyRent: 1, deposit: 1 })).code === "CONFLICT", null);
const sNow = idOf(await boss("shop.admin.createSale", { gridId: gid("003"), productName: "而家賣", quantity: 1, unitPrice: 10, saleDate: hkToday }));
const sNew = idOf(await boss("shop.admin.createSale", { gridId: gid("003"), productName: "續約期賣", quantity: 1, unitPrice: 20, saleDate: shift(NEW_START, 5) }));
const sales = await boss("shop.admin.listSales", {}, true);
ck("兩段租約期嘅銷售都計入陳小姐", sales.find((s) => s.id === sNow).tenantName === "陳小姐" && sales.find((s) => s.id === sNew).tenantName === "陳小姐", sales);
const gen = await boss("shop.admin.generateMonthRent", { month: NEW_START.slice(0, 7) });
const bills = (await boss("shop.admin.listRent", { month: NEW_START.slice(0, 7) }, true)).filter((r) => r.gridCode === "003");
ck("新租約開始嗰個月嘅租金單用新租約（$600）", bills.some((b) => b.leaseId === ap.leaseId && Number(b.amount) === 600), [gen, bills]);
await boss("shop.admin.endLease", { id: l1 });
ck("終止舊租約之後，格仔 003 仍然係已租出（新租約生效緊）", (await boss("shop.admin.listGrids", undefined, true)).find((g) => g.code === "003").status === "occupied", null);
await boss("shop.admin.endLease", { id: lBob });
ck("冇其他租約嘅格仔終止後照舊變招租", (await boss("shop.admin.listGrids", undefined, true)).find((g) => g.code === "004").status === "vacant", null);

// ── 店主收返 ──
await boss("shop.admin.setTenantRenewal", { id: tMay, enabled: false });
ck("店主關閉之後：租客見唔到、唔可以申請", (await mine()).enabled === false && (await may("shop.requestRenewal", { leaseId: ap.leaseId })).code === "FORBIDDEN", null);

console.log(`  → ${pass} 通過 / ${fail} 失敗`);
process.exit(fail ? 1 : 0);
