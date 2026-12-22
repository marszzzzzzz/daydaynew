# STATUS — 日日新格仔鋪 (DayDayNew.HK)

> Last updated: 2026-12-21 · HEAD see `git log` on `main` · all work committed & pushed · production deployed (see `HANDOFF.md` for the current to-do list and what the owner is using)

## 0. Quick reference

| Item | Value |
|---|---|
| Project root (git repo) | `~/Downloads/Kimi_Agent_格仔鋪網站MVP/app` |
| GitHub | `https://github.com/marszzzzzzz/daydaynew` — **PUBLIC** repo, branch `main` |
| Production | `https://daydaynew.trize.shop` (Vercel team `trizemars-projects`, Hobby plan, project `gridbox-shop`, deployment URLs `daydaynew-shop-*.vercel.app`, region `sin1`) |
| Database | Supabase project **DDN**, ref `gndrrgqihsbweocoedvp`, region `ap-southeast-1`, schema **`gridbox`** (16 app tables; an unused legacy `showcase_settings` table is still in production, empty) |
| Owner login | `adminddn` (password only in local `app/.env` → `OWNER_PASSWORD`; never committed) |
| Local dev URL | `http://localhost:4100` (`npm run dev` or `npm run build && npm start`) |
| Stack | React 19 + Vite 7 + Tailwind 3 + shadcn/ui · Hono + tRPC 11 (superjson) · Drizzle ORM · **node-postgres (`pg`)** · Recharts · PGlite for local tests |
| Language of UI copy | Cantonese (繁體) |

### Commands
```bash
npm run dev            # Vite + Hono dev server :4100
npm run build && npm start   # prod build, :4100 (uses .env → Supabase)
npm run check          # tsc -b
npm test               # vitest (server/, contracts/, src/lib/, src/pages/ *.test.ts — 14 files, 156 tests)
npm run setup          # interactive .env creation (DB password, SESSION_SECRET, owner)
npm run owner:create -- <user> <pass> [name]   # create/reset owner (min 8 chars)
npm run vercel:env     # push DATABASE_URL + new SESSION_SECRET + DEMO_MODE=false to Vercel (sensitive)
npm run db:backup      # read-only dump → backups/gridbox-YYYYMMDD-HHMMSS/ (gitignored)
vercel deploy --prod --yes   # deploy, ~7 min; commit author email must be the GitHub noreply one; if it fails instantly with "Not authorized" retry once (see 3.2)
```

---

## 1. Current Progress

### 1.1 Features completed (chronological)
1. **SQLite → Supabase Postgres** (`gridbox` schema, RLS on, `anon`/`authenticated` revoked); local tests use PGlite.
2. **Security**: removed Kimi OAuth; public registration = tenant only; owner via env/CLI; `DEMO_MODE` gate; `auth.me` strips `passwordHash`; required `SESSION_SECRET` (≥32); login lockout (8 fails / 15 min, per instance); session cookie `gridbox_sid` HttpOnly SameSite=Lax 30 d.
3. **Vercel deploy** via Build Output API (`scripts/build-vercel.mjs`): static → CDN, `server/vercel-entry.ts` bundled to one Function `/api/*`.
4. **DB driver fix**: postgres-js → `pg` Pool (postgres-js pipelined parallel queries → Supabase transaction pooler 6543 hung → Vercel 30 s timeouts / "Unexpected token 'A'" popups).
5. **Branding**: 日日新格仔鋪 / DayDayNew.HK; logo `public/logo.png` (160px) + `public/favicon.png` (64px); address 「北角 · 每日 11:30 – 19:30」.
6. **Grid wall** (`GridWall.tsx`): 7 shelves × 10 columns, column-major numbering (001–007 = column 1). 大格 = shelves 3–4, all 10 columns → **20 grids**: 003,004,010,011,017,018,024,025,031,032,038,039,045,046,052,053,059,060,066,067 ($700); others 中格 ($500). Every cell links to WhatsApp.
7. **WhatsApp CTA**: `+852 9149 2405` on every grid cell + "How it works" button (`src/const.ts → whatsappLink(gridCode?)`).
8. **Logout fix** (`useAuth.ts`): clears `auth.me` cache + `window.location.replace(/login)`.
9. **Friendly API errors**: client fetch wrapper converts non-JSON responses to Chinese messages; Hono `app.onError` returns JSON.
10. **POS CSV import** (`PosImport.tsx`, `importPosSales`): raw 「商品銷售_明細」 file; `NN格` → grid `0NN`; other categories → 店舖直銷; `租金|按金` categories skipped; 合計 row skipped; preview (dryRun) → confirm; duplicate-period guard via note prefix `[POS start~end]`; sale date picked by user (default = period end − 1 day).
11. **Edit-row fix** for sales tables (amount column live-calculated, note under product).
12. **Admin 10 兼職人工 (payroll)**: **attendance-machine CSV import** (「員工考勤_明細」: staff no.-name, shift count, HH:MM:SS hours; preview → confirm; auto-creates new staff with entered rate; re-import replaces and clears manual edits; 合計 row checksum; **whole hours only — floor** e.g. 24:07:13 → 24 h), **owner can edit each attendance record** (hours, rate, or pay override + reason; 「已手動修改」 badge), employees (with 工號 `staffCode`), manual shifts (overnight, break, per-shift rate snapshot), monthly summary, pay-out lock, CSV export. **MPF removed** (staff not enrolled; pay = gross).
21. **Tenant first-login onboarding** (real tenants primary): login page numbered guided fields (①用戶名 ②密碼 ③登入, tenant-first hints); on first visit to /tenant (`users.onboardedAt` null) an animated wizard — welcome (grid wall assembles, tenant's own grids glow) → contact (HK phone normalised `XXXX XXXX`, email; saved to their tenant record) → change own password (live checklist) → done → 6-stop **spotlight tour** (total, month, grid, trend/開通, items, help). 「稍後」 = hide for this browser session only; finishing/skipping the tour sets `onboardedAt`. Header 「使用教學」 replays the tour or edits contact/password. Demo tenant: welcome + tour only. Unlinked accounts get a 3-step guide with copyable username and 20 s auto-poll (wizard opens as soon as the owner links them). Animations are CSS only (`ob-*` in `src/index.css`), all disabled under `prefers-reduced-motion`.
22. **Edit lease in place** (Admin 05 「修改」 on every row): dates, rent-free days, rent, deposit, note; Enter saves, Esc cancels; date change re-matches sales. Changing grid/tenant still = end + new lease. `rentFreeDays` is informational only (does not extend dates or reduce rent bills).
23. **「最新宣傳」floating banner**: one site-wide promo (table `site_banner`, single row id=1) edited in Admin 13 (on/off, title ≤40, body ≤200, optional link + button text, optional start/end date in HK time, inclusive) with live preview. Shown on Home only: bottom-right (full-width bottom on mobile), slides in ~0.9 s after load. Visitor × stores the banner `version` in localStorage; every save bumps version so it reappears. Links limited to `https://`, `http://`, `whatsapp://` or site paths `/…` (no `javascript:`/`data:`/`//`).
24. **Home product carousel + product SEO** (Admin 14 「商品 SEO」; since 2026-12-13 also Staff 05 「商品 SEO」 — staff can do everything here except converting Facebook posts): Home section 「店內好物」 between the grid wall and the black stats band — two auto-scrolling rows (CSS marquee, both leftward, pause on hover/focus; static + manual scroll under `prefers-reduced-motion`; < 4 items = no motion). Top = **最新商品** (products added from Facebook posts via Admin 15 「轉做商品」, or ticked in Admin 14; `latestAt` = FB post time / tick time, newest first, Home shows the latest 12), bottom = **熱銷產品** (owner ticks in Admin 14 and orders with ↑↓; the Admin 14 list is sorted by POS quantity to help pick). Both rows are owner-curated — no POS names are published automatically; hidden products are excluded. Cards 150px (mobile) / 200px, 1:1 photo or typographic placeholder, price = latest unit price, click → WhatsApp with the product name. No on/off switch: the section appears as soon as either row has a product, and disappears when both are empty. Per product (keyed by POS name = `sales.productName`): public SEO name ≤60, description ≤160, keywords, category, 最新/熱銷/hidden (hidden is exclusive with both rows), photo (browser-compressed to ≤800px WebP ≤400KB, stored in DB, served from `/api/products/:id/image?v=N` with immutable cache). Live SEO score (7 checks), Google snippet preview, AI-answer preview. Public output: schema.org `ItemList`/`Product` JSON-LD on Home (escaped `<`) and server-rendered **`/llms.txt`** (shop info, rent, latest products, best sellers) for AI crawlers that don't run JS. SEO names never change sales records/tenant reports.
25. **Facebook page sync** (Admin 15 「Facebook 消息」): reads the owner's **own** Page posts via Meta Graph API (`GET /{FB_PAGE_ID}/posts`, `FB_GRAPH_VERSION` default v26.0, newest first, stops at the first known post, max 2 pages of 25). Each new post lands in an inbox (`fb_posts`, status new/done/ignored) with a rule-based insight (type 招租/租戶公告/活動/新貨/其他, grid codes, prices, summary); if `ANTHROPIC_API_KEY` is set, Claude (`claude-opus-5-5`, effort low, structured output, `fallbacks: "default"`) re-analyses up to 6 posts per sync (summary, grid codes, products+prices, event dates, follow-ups); output always passes `sanitizeInsight`; transient AI errors keep `aiPending` for the next sync. Nothing changes official data until the owner confirms: **轉做商品** (upserts `products` incl. new `listPrice`, optional post photo downloaded only from `*.fbcdn.net`, no redirects, ≤400KB; featured) or **轉做宣傳橫幅** (saves the site banner with a 「睇 Facebook 帖文」 link), or 標記已處理 / 略過 / 重新整理. Sync: 「立即同步」 button + Vercel Cron `0 1 * * *` (HK 09:00) → `GET /api/cron/facebook-sync` with `Authorization: Bearer $CRON_SECRET` (timing-safe; 401 otherwise). Groups / other pages / Messenger are not supported (Meta removed the Groups API; others need App Review). Token lives only in Vercel env, never in the DB or responses.
13. **Admin 11 租戶銷售**: per-tenant / unleased-grid ranking for a period, prior-period comparison, top products, daily bars, CSV, "立即重新配對".
14. **Lease ↔ sales auto-assignment**: `assignSalesToLeases()` after createLease / updateLease / imports; `unassignSalesOutsideLease()` on date change; POS import credits tenant only if sale date ∈ lease.
15. **Tenant page simplified**: total sales + per-item totals; month filter; grid filter (multi-grid tenants); no notes/barcodes sent.
16. **Tenant trend chart** (`SalesTrend.tsx`): revenue columns + top-5 product lines, day/week/month, period list drill-down (month→week→day), stable per-product colours.
17. **Owner approval gate** for tenant analytics: `tenants.analyticsEnabled` (default false) + approver/time; Admin 06 「批准開通 / 取消」.
18. **In-page dialogs** (`AppDialog.tsx`) replacing all 18 `window.confirm/prompt` (Claude in-app browser auto-cancels native dialogs).
19. **Admin 12 銷售分析**: whole-shop trend (scope 全店/格仔/直銷, filter by tenant or grid), grid vs direct split per period.
20. **Backup tooling**: `npm run db:backup` (restore.sql + per-table JSON + manifest SHA-256); restore verified in PGlite.
26. **Home carousel deep link** (2026-11-07): Admin 14 「去首頁睇 ↗」 opens `/#products` and now scrolls to the carousel once its data has loaded (`ProductShowcase.tsx` + `src/lib/scrollToHash.ts`). Other hashes (`#pricing`, …) still do not scroll on a cold load — same cause, not fixed.
27. **Product SEO photo upload fix** (2026-11-10): `ActionButton` (`src/pages/admin/ui.tsx`) had no `type`, so inside a `<form>` the 「上載相片」 button submitted the form (saved, closed the editor, unmounted the file input → upload lost). Now `type` defaults to `"button"` when `onClick` is given and `"submit"` when not; explicit `type` wins. Test: `src/pages/admin/ui.test.ts`.
28. **Admin 12 貨品排行** (`src/pages/admin/tabs/analytics/ProductRankings.tsx`, `server/salesRanking.ts`, `shop.admin.productRanking`): under the trend chart, two panels sharing the scope/tenant/grid filter plus its own period (最新一個月 / 3 / 12 個月 / 全部, calendar months anchored on the latest sale month, `src/lib/rankingRange.ts`): (1) top products by **quantity** (10, expandable to 30; ties → amount → name), (2) best sellers **per category** (category = `products.category` set in Admin 14; products without one go to 「未分類」, always last; 3 shown per category, expandable to 10).
29. **Admin 05 租金確認** (`contracts/leaseRent.ts`, `src/pages/admin/tabs/leases/{RentSummaryCell,LeaseRentPanel}.tsx`, `shop.admin.leaseRentOverview`, `confirmLeaseMonth`): every lease shows 「已確認 X / Y 個月」, overdue months/amount and amount received; 「每月租金」 expands a month-by-month list over the lease period (已確認 / 未收 / 未開單 / 免租). A month fully inside the rent-free days with no bill is 免租 (nothing to collect); an existing bill always wins. 「確認已收」 creates the bill if missing (amount = lease rent) then marks it paid with today's HK date (an already-paid month is left alone); 「改回未收」 reverts. Overdue = month <= current HK month and not confirmed. Bills outside the lease period are counted in a warning, not in the month list.
30. **Admin 05 租戶月結單** (`contracts/statement.ts`, `src/pages/admin/tabs/leases/{MonthlyStatement,StatementTable,StatementHistory}.tsx`, new table `tenant_statements`): pick tenant + month (default last month) → per grid: 銷售 (that grid's sales in the month, assigned to the tenant), **Payroll = sales x 100%** (`PAYROLL_RATE_PERCENT`), 租金 (from item 29; free month = $0), **Payback = sales** (rent is listed, **not** deducted). 「確認月結單」 recomputes on the server and saves a frozen snapshot (one per tenant+month; later sales/rent changes do not alter it; the UI warns 「確認之後數字有變」 when live numbers differ — a rent bill being paid afterwards does not count as a change). 「撤銷月結單」 deletes it so it can be recomputed. Future months and months with no grids are rejected. History table lists each tenant's monthly payback with a total. Hidden sales (item 31) **are** counted here.
31. **Hide a sale from tenants** (Admin 03 「修改」 → 「隱藏」, column `sales.hidden`, default false): hidden rows are excluded from everything a tenant sees (`myItems` incl. totals/month/grid options, `myTrend`, `mySummary`) but still counted in all owner/staff reports (shop trend, ranking, weekly report, tenant sales report, statements). Only the owner may change `hidden` (`updateSale` → FORBIDDEN for staff); editing other fields never resets it; the list shows an 「已隱藏」 badge. Only grid sales show the checkbox (direct sales have no tenant page).
32. **`generateMonthRent` respects lease dates** (Admin 04 「開立本月租金單」, `leaseMonthKind` in `contracts/leaseRent.ts`, shared with `buildRentSchedule`): only active leases whose period covers the month **and** whose month is not fully rent-free get a bill; returns `{created, skipped, outside, free}` and the toast lists why leases were skipped.
33. **Change a sale's grid** (Admin 03 「修改」 → 格仔 dropdown incl. 「直銷」; `updateSale {gridId?: number|null}`): the tenant is recomputed from the lease covering the sale date (active preferred, ended leases count — same rule as `assignSalesToLeases`; `findLeaseTenantOnDate`), also when only `saleDate` changes; returns `{ok, tenantName}` and the toast says which tenant (or that no lease covers that date). Moving to 直銷 clears tenant and `hidden`; unknown grid → BAD_REQUEST. Staff may do this on their own rows. Use it for POS rows whose category was not 「NN格」 (e.g. 「old」) and so were imported as 直銷. Confirmed statements stay frozen.
34. **Tenant lease renewal requests** (`contracts/renewal.ts`, `server/renewalRouter.ts`, `server/queries/renewals.ts`, `src/components/tenant/RenewalSection.tsx`, `src/pages/admin/tabs/leases/RenewalRequests.tsx`, new table `lease_renewals`, column `tenants.renewalEnabled`): the owner opens it per tenant in Admin 06 (「續約申請」 開放／收返). The tenant page then shows 「租約 · 續約」: each unexpired lease with days left, an optional message and 「申請續約」, the pending state (tenant can cancel), a rejection with the owner's reply (can re-apply), or 「已續約 ✓」 with the new period/rent. Term length and rent are decided by the owner: Admin 05 「續約申請」 (pending count badge; also a tile on 01 總覽) pre-fills new start = old end + 1 day, end = +1 year, same rent/deposit, free days 0, plus a reply; 批准 creates a **new lease** (note 「續約自 …」) and the old lease runs to its end date; 拒絕 asks for an optional reason. One pending request per lease (partial unique index); an approved lease cannot be requested again; approve locks the request first and reverts to pending if lease creation fails.
   - **Back-to-back leases per grid**: `createLease`/`updateLease`/approval reject only *overlapping* active leases on the same grid (was: any active lease). `findActiveLeaseByGrid(gridId, date?)` prefers the lease covering the date (createSale, CSV import, POS import pass the sale date). `endLease` leaves the grid occupied if another active lease remains. Stats: 「生效中租約」 counts only started leases, 「30 日內到期」 skips renewed leases, the tenant sales report's current rent ignores not-yet-started leases; tenant `grids` list is de-duplicated.
35. **Admin 05 每月轉賬** (2026-12-22, **not deployed yet**; `contracts/payout.ts`, `server/payoutRouter.ts`, `server/queries/payouts.ts`, `src/pages/admin/tabs/leases/{TenantPayouts,PayoutTable}.tsx`, new table `tenant_payouts`): one row per tenant per month with the sales total (hidden sales included, rent not deducted, same as statement payback). 「記錄已轉賬」 stores amount + date; 「改回未轉賬」 deletes the record. It only records, it never moves money. `markPayoutPaid` takes the amount shown on screen and rejects with CONFLICT if sales changed since. Later sales changes show as a difference. Grid sales with no lease on that day are not counted, only mentioned below the table. Owner only.

### 1.2 Files created
| Path | Purpose |
|---|---|
| `server/app.ts` | Hono app (`/api/*`, lazy `initDb`+`ensureDb`, JSON `onError`) |
| `server/boot.ts` | local/Docker entry (static + listen :4100) |
| `server/vercel-entry.ts` | Vercel Function entry (`getRequestListener(app.fetch)`) |
| `server/auth/session.ts`, `server/auth/types.ts` | JWT (HS256) sign/verify, `authenticateRequest` |
| `server/payrollRouter.ts` | payroll tRPC router |
| `db/ddl.ts` | idempotent DDL run at boot |
| `db/create-owner.ts` | `npm run owner:create` |
| `db/migrations/0001_gridbox.sql` | generated from `db/ddl.ts` + REVOKE (paste into Supabase SQL editor) |
| `contracts/payroll.ts`, `contracts/attendance.ts` (+ `.test.ts`) | payroll rules, attendance CSV parser + 16 unit tests |
| `src/components/AttendanceImport.tsx` | attendance CSV upload/preview/confirm |
| `src/components/onboarding/*` | tenant wizard steps, `SpotlightTour`, `GuidedField`, `UnlinkedGuide`, `HelpMenu`, `useTenantOnboarding`, tour copy `tenantTour.ts` |
| `contracts/facebook.ts` (+ test), `server/facebook/{graph,analyze,sync}.ts`, `server/facebookRouter.ts`, `server/queries/facebook.ts`, `src/pages/admin/tabs/facebook/{FacebookTab,PostCard,ApplyForms,SetupGuide}.tsx` | Facebook page sync |
| `contracts/products.ts` (+ test), `server/productsRouter.ts`, `server/queries/products.ts`, `server/llmsTxt.ts`, `src/components/showcase/{ProductCard,ProductShowcase}.tsx`, `src/pages/admin/tabs/products/{ProductsTab,ProductEditor,SeoPanel}.tsx`, `src/lib/imageResize.ts` | product carousel + SEO |
| `contracts/banner.ts` (+ test), `server/bannerRouter.ts`, `src/components/banner/{BannerCard,PromoBanner}.tsx`, `src/pages/admin/tabs/BannerTab.tsx` | promo banner rules, API, UI |
| `contracts/onboarding.ts`, `src/lib/tourPlacement.ts` (+ tests) | HK phone/email schema, password checklist; tour card placement |
| `src/components/PosImport.tsx` | POS preview/import UI (`isPosCsv`, `PosImport`) |
| `src/components/SalesTrend.tsx` | shared trend chart (renamed from `TenantTrend.tsx`) |
| `src/components/AppDialog.tsx` | `askConfirm` / `askPrompt` / `<DialogHost/>` |
| `src/pages/admin/tabs/PayrollTab.tsx` | Admin 10 |
| `src/pages/admin/tabs/TenantSalesTab.tsx` | Admin 11 |
| `src/pages/admin/tabs/AnalyticsTab.tsx` | Admin 12 |
| `src/pages/admin/tabs/analytics/{ProductRankings,RankRow}.tsx`, `server/salesRanking.ts`, `src/lib/rankingRange.ts` (+ tests) | Admin 12 product rankings (item 28) |
| `contracts/leaseRent.ts` (+ test), `src/pages/admin/tabs/leases/{RentSummaryCell,LeaseRentPanel}.tsx` | monthly rent schedule + confirm (item 29) |
| `contracts/statement.ts` (+ test), `src/pages/admin/tabs/leases/{MonthlyStatement,StatementTable,StatementHistory}.tsx` | tenant monthly statement (item 30) |
| `src/lib/scrollToHash.ts` (+ test), `src/pages/admin/ui.test.ts` | hash scroll (item 26), `ActionButton` type (item 27) |
| `public/logo.png`, `public/favicon.png` | brand assets |
| `scripts/setup-env.mjs` | interactive `.env` |
| `scripts/vercel-env.mjs` | push env to Vercel without printing values |
| `scripts/build-vercel.mjs` | Build Output API v3 |
| `scripts/backup-db.mjs` | DB backup |
| `scripts/loop-test.mjs` | 4-phase E2E (57 checks) |
| `scripts/ranking-test.mjs` (20), `scripts/lease-rent-test.mjs` (26), `scripts/statement-test.mjs` (24), `scripts/sales-hidden-test.mjs` (19), `scripts/rent-generate-test.mjs` (10), `scripts/sale-regrid-test.mjs` (15), `scripts/renewal-test.mjs` (37) — new API E2E tests for items 28–34, each needs a **fresh** server (empty DB, boss/BossPass!2026) | API E2E tests |
| `scripts/facebook-test.mjs` (31, starts its own fake Graph API + fake Claude on :3299; server env in the file header), `scripts/products-test.mjs` (35), `scripts/tenant-onboarding-test.mjs` (18), `lease-edit-test.mjs` (10), `banner-test.mjs` (17), `scripts/payroll-test.mjs` (38, reads `~/2026ai/員工考勤_明細-*.csv`), `tenant-sales-test.mjs` (16), `assign-sales-test.mjs` (6), `tenant-multigrid-test.mjs` (6), `tenant-trend-test.mjs` (13), `tenant-analytics-approval-test.mjs` (12), `shop-trend-test.mjs` (13) | API E2E tests |
| `vercel.json`, `.vercelignore`, `.env.example`, `.gitignore`, `README.md`, `STATUS.md` | config/docs |

### 1.3 Files modified (major)
`server/shopRouter.ts`, `server/queries/shop.ts`, `server/queries/connection.ts`, `server/accountRouter.ts`, `server/middleware.ts`, `server/bootstrap.ts`, `server/lib/{env,cookies,vite}.ts`, `server/router.ts`, `server/context.ts`, `server/queries/users.ts`, `db/schema.ts`, `db/seed-lib.ts`, `contracts/gridLayout.ts`, `contracts/constants.ts`, `src/App.tsx`, `src/const.ts`, `src/index.css`, `src/providers/trpc.tsx`, `src/hooks/useAuth.ts`, `src/components/{GridWall,DashHeader}.tsx`, `src/pages/{Home,Login,TenantDashboard,StaffDashboard}.tsx`, `src/pages/admin/AdminDashboard.tsx`, `src/pages/admin/tabs/{CsvTab,DemoTab,GridsTab,LeasesTab,RentTab,SalesTab,TenantsTab}.tsx`, `index.html`, `package.json`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.server.json`, `Dockerfile`.

### 1.4 Files deleted / moved
- `api/` → **`server/`** (all backend; `api/` name reserved by Vercel).
- Deleted: `api/kimi/auth.ts`, `api/kimi/platform.ts`, `db/seed.ts`, `drizzle.config.ts`, `src/components/TenantTrend.tsx` (→ `SalesTrend.tsx`).
- Removed deps: `sql.js`, `@types/sql.js`, `@aws-sdk/*`. Added: `pg`, `@types/pg`, `@electric-sql/pglite`, `postgres` (only used by `scripts/setup-env.mjs`).
- Outside repo: backup of pre-migration app at `~/Downloads/Kimi_Agent_格仔鋪網站MVP/app.bak-sqlite-v2/`; Hermes project moved to `~/Downloads/hermes-dashboard`.

---

## 2. Technical Details & Context

### 2.1 Environment keys (`app/.env`, Vercel env)
| Key | Notes |
|---|---|
| `DATABASE_URL` | Supabase **transaction pooler** `postgresql://postgres.gndrrgqihsbweocoedvp:<pw>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`. Empty → PGlite (dev only; prod requires it unless `PGLITE_DIR` set) |
| `SESSION_SECRET` | ≥32 chars; Vercel has a different value from local |
| `OWNER_USERNAME` / `OWNER_PASSWORD` / `OWNER_NAME` | bootstrap creates owner only if none exists |
| `FB_PAGE_ID` / `FB_PAGE_TOKEN` | Facebook Page id + long-lived Page token (Admin 15); empty = feature off. `FB_GRAPH_VERSION` default `v26.0`; `FB_GRAPH_BASE` tests only |
| `CRON_SECRET` | Vercel Cron bearer for `/api/cron/facebook-sync`; empty = cron returns 401 |
| `ANTHROPIC_API_KEY` | optional; enables Claude post analysis (else rule-based). `ANTHROPIC_BASE_URL` tests only |
| `DEMO_MODE` | `false` in prod; `true` enables demo login + demo seed; switching off deletes `local:demo-*` users |
| `PGLITE_DIR` | local/test only (`memory://` for tests) |
| `PORT` | default 4100 |
| `VERCEL` | auto; pool `max: 5` on Vercel else 10 |

### 2.2 DB schema (`db/schema.ts`, pgSchema `gridbox`; camelCase quoted columns; money = `numeric(12,2)` → string)
- `users(id serial, unionId uniq "local:<lowercase username>", name, email, avatar, passwordHash "s2$salt$hex" scrypt, role 'user'|'staff'|'admin', createdAt, updatedAt, lastSignInAt, onboardedAt (tenant first-login guide done; null = show))`
- `tenants(id, userId→users SET NULL, name, phone, email, note, analyticsEnabled bool default false, analyticsApprovedAt timestamptz, analyticsApprovedBy→users, …)`
- `grids(id, code uniq '001'..'070', size 'M'|'L', monthlyRent, status 'vacant'|'occupied'|'reserved')`
- `leases(id, gridId→grids, tenantId→tenants, startDate, endDate 'YYYY-MM-DD', rentFreeDays, monthlyRent, deposit, status 'active'|'ended', note)`
- `sales(id, gridId→grids NULL=店舖直銷, tenantId→tenants NULL=unassigned, saleDate 'YYYY-MM-DD', saleTime 'HH:MM'|null, productName, quantity int, unitPrice, totalAmount, note, hidden bool default false (hidden from tenant pages only), createdBy→users)`
- `rent_records(id, leaseId, gridId, tenantId, month 'YYYY-MM', type 'rent'|'deposit', amount, status 'unpaid'|'paid', paidAt, note)`
- `employees(id, name, staffCode (考勤機工號, partial UNIQUE), phone, hourlyRate, mpfEnrolled (deprecated, unused), active bool, note)`
- `attendance(id, employeeId, month, shiftCount, seconds (raw clock), hours (floored whole hours, editable), hourlyRate snapshot, payOverride (null = hours × rate), editedAt, note, period, createdBy)`, UNIQUE(employeeId, month) — one imported row per staff per month
- `shifts(id, employeeId, workDate, startTime, endTime 'HH:MM', breakMinutes, hourlyRate snapshot, note, createdBy)`
- `payroll_payments(id, employeeId, month, hours, basePay, adjustment, grossPay, mpfEmployee/mpfEmployer (deprecated, always 0), netPay (= gross), paidAt, note)`, UNIQUE(employeeId, month)
- `tenant_statements(id, tenantId→tenants (FK, no cascade: a tenant with statements cannot be deleted), tenantName snapshot, month 'YYYY-MM', payrollRate numeric(5,2) (% used when confirmed), lines JSON text (StatementLine[]), totalSales/totalPayroll/totalRent/totalPayback, confirmedBy→users, confirmedAt)`, UNIQUE(tenantId, month)
- `tenant_payouts(id, tenantId→tenants (FK, no cascade), month 'YYYY-MM', amount (sales total when recorded), paidAt 'YYYY-MM-DD', createdBy→users SET NULL, createdAt)`, UNIQUE(tenantId, month); a row = transferred
- `lease_renewals(id, leaseId→leases CASCADE, tenantId→tenants CASCADE, status pending|approved|rejected|cancelled, message, reply, newLeaseId→leases SET NULL, requestedAt, decidedAt, decidedBy→users SET NULL)`, partial UNIQUE(leaseId) WHERE status='pending'; `tenants.renewalEnabled boolean default false`
- `fb_posts(id, postId uniq, createdTime, message, permalink, imageUrl, type, insight JSON text, analyzedBy rule|ai, aiPending, status new|done|ignored, action, reviewedBy, reviewedAt, fetchedAt)`; `fb_sync(id=1, lastSyncAt, lastOk, lastMessage, lastNew)`
- `products(id, sourceName uniq = POS name, displayName, description, keywords, category, listPrice numeric|null (overrides POS price on Home), latestAt timestamptz|null (最新商品), featured (Drizzle `bestSeller`, 熱銷), featuredRank (Drizzle `bestSellerRank`), hidden, image data-URL|null, imageVersion, updatedBy, updatedAt)`; `showcase_settings` is no longer used (table left in production, empty); index `sales_product_idx`
- FK prevents deleting tenants/grids with history → middleware maps 23503 to 「呢項資料仍有相關記錄…」.
- Schema changes = edit `db/schema.ts` **and** `db/ddl.ts` (use `ADD COLUMN IF NOT EXISTS`), regenerate `db/migrations/0001_gridbox.sql`; DDL auto-runs on first request after deploy.

### 2.3 Server architecture
- `server/app.ts`: middleware lazily `initDb()` + `ensureDb()` (DDL, owner, seed) once per instance; `bodyLimit 50MB` (Vercel caps ~4.5 MB).
- `server/middleware.ts`: `publicQuery` / `authedQuery` / `staffQuery` (staff|admin) / `adminQuery`; `errorFormatter` (zod → Chinese, FK → Chinese, raw SQL hidden).
- `server/queries/connection.ts`: `pg.Pool({ max, idleTimeoutMillis 20000, connectionTimeoutMillis 10000, query_timeout 15000, ssl rejectUnauthorized:false })`; `drizzle-orm/node-postgres`. **Do not reintroduce postgres-js for the app.**
- Grid rules: `contracts/gridLayout.ts` (`GRID_SHELVES=7`, `GRID_COLUMNS=10`, `LARGE_SHELVES={3,4}`, `LARGE_COLUMN_RANGE {1..10}`, `gridColumnOf`, `gridShelfOf`, `gridSizeOf`, `gridRentOf`).
- Payroll rules: `contracts/payroll.ts` (`MIN_WAGE_HKD = 42.1`, `shiftHours` overnight-aware, `computeMonthPay(shifts, attendance|null, adjustment)` → `{shifts, hours, base, adjustment, gross, belowMinWage}`; no MPF). Attendance parser: `contracts/attendance.ts` `parseAttendanceCsv` (BOM/CRLF/tab-tolerant, month from period start, rejects totals mismatch / duplicates / bad durations); hours = floor(seconds/3600); pay = `attendancePay()` = payOverride ?? hours × rate.

### 2.4 tRPC API (`/api/trpc/<path>`, superjson; batch GET `?batch=1`)
**public**: `ping`, `shop.publicStats`, `shop.publicGridWall`, `shop.dbHealth`, `account.config`, `account.register`, `account.login`, `account.demoLogin` (DEMO_MODE only), `auth.logout`
**authed (tenant)**: `auth.me`, `shop.myItems {month?, gridCode?}` → `{tenant, analyticsEnabled, grids, gridOptions, gridCode, months, totalAmount, totalQty, items[]}`, `shop.myTrend {granularity, from, to, gridCode?}` (FORBIDDEN unless `analyticsEnabled`), `shop.mySales`, `shop.mySummary`, `shop.myTenantProfile` (legacy, used by tests)
**staff+admin**: `shop.admin.listGrids`, `listSales {from?,to?,gridId?,tenantId?,mine?}`, `weeklyReport`, `createSale`, `updateSale` (staff: own rows only), `deleteSale`, `importSales {rows[]}`, `importPosSales {saleDate, csvText, dryRun}`
**facebook** (all admin): `facebook.status` (`{configured, aiEnabled, cronEnabled, lastSyncAt, lastOk, lastMessage, counts}`), `facebook.sync`, `facebook.list({status, limit})`, `facebook.reanalyze({id})`, `facebook.setStatus({id, status})`, `facebook.applyBanner({id, title, body, startDate, endDate})`, `facebook.applyProduct({id, sourceName, displayName, description, listPrice, useImage, featured})`. Plain route `GET /api/cron/facebook-sync`.
**products**: `products.showcase` (public → always `{latest, bestSellers}`, cards `{name, description, category, price, imageUrl}` — no quantities; each row can be empty, the Home section disappears when both are), `products.list` (staff+admin; `{search, filter: all|todo|latest|bestSeller|hidden, limit}` → rows with qty/lastSold/price/score + counts), `products.save` (staff+admin; `productInputSchema` — `latest`/`bestSeller`, hidden is exclusive with both), `products.setImage` (staff+admin; webp/jpeg/png data URL ≤400KB or null; SVG rejected), `products.reorderBestSellers` (staff+admin). Facebook 「轉做商品」 (`facebook.applyProduct`) stays admin-only. The old `settings`/`saveSettings` procedures are gone. Plain routes: `GET /api/products/:id/image`, `GET /llms.txt` (Vercel route `^/llms\.txt$ → /api` in `scripts/build-vercel.mjs`).
**banner**: `banner.current` (public → `{title, body, linkUrl, linkLabel, version}` or null when off/out of date range), `banner.get` (admin), `banner.save` (admin; `bannerInputSchema`) → `{ok, version, live}`.

**tenant (authed)**: all tenant reads (`myItems` incl. month/grid options, `myTrend`, `mySummary`) exclude `sales.hidden = true`. `shop.myItems` (+`contact {phone, email}`), `shop.updateMyContact {phone, email}` (contactSchema; NOT_FOUND if unlinked), `shop.myRenewal` → `{enabled, today, leases[{leaseId, gridCode, startDate, endDate, monthlyRent, daysLeft, request|null, renewedTo|null}]}`, `shop.requestRenewal {leaseId, message?≤500}` (FORBIDDEN if not enabled, NOT_FOUND not own/active, CONFLICT pending or already renewed), `shop.cancelRenewal {id}` (own pending only), `account.changePassword {currentPassword, newPassword}` (demo forbidden, shares login rate-limit), `account.completeOnboarding` (sets onboardedAt once).

**admin**: `shop.admin.stats`, grids CRUD, `listTenants` (incl. analytics fields), `listUsers`, `createTenant`, `updateTenant {userId}`, `setTenantAnalytics {id, enabled}`, `deleteTenant`, `listLeases`, `createLease` → `{id, assigned}`, `updateLease {id, startDate?, endDate?, rentFreeDays?, monthlyRent?, deposit?, note?}` → `{ok, assigned}` (NOT_FOUND; end must be after start, checked against stored date when only one changes; grid/tenant not editable), `endLease`, `assignSalesToLeases`, `shopTrend {granularity, from, to, scope 'all'|'grids'|'direct', tenantId?, gridCode?}`, `salesDateRange`, `productRanking {from, to, scope?, tenantId?, gridCode?}` → `{from, to, totalQty, totalAmount, productCount, topByQty[≤30], categories[{category, uncategorized, qty, amount, productCount, top[≤10]}]}`, `leaseRentOverview` → `{currentMonth, items[{leaseId, months[], summary}]}`, `confirmLeaseMonth {leaseId, month, paidAt?}` (BAD_REQUEST outside the lease period), `statementPreview {tenantId, month}` → `{live, confirmed|null, changedSince, …}`, `confirmStatement {tenantId, month}` (CONFLICT if one exists, BAD_REQUEST for future/empty months), `deleteStatement {id}`, `listStatements {tenantId?}`, `setTenantRenewal {id, enabled}`, `listRenewals` (pending first, with tenant/grid/current lease terms), `approveRenewal {id, startDate, endDate, monthlyRent, deposit, rentFreeDays?, reply?}` → `{ok, leaseId, assigned}` (CONFLICT if not pending or overlapping, BAD_REQUEST end ≤ start), `rejectRenewal {id, reply?}`, `updateSale {…, hidden?, gridId?}` → `{ok, tenantName}` (hidden: admin only; gridId recomputes tenant), `tenantSalesReport {from,to}`, rent CRUD, `exportCsv`, `importGrids`, demo endpoints; `account.createAccount`, `account.resetPassword`, `account.setUserRole`; `payroll.*` (rules, employees CRUD (+`staffCode`), shifts CRUD, `importAttendance {csvText, month?, newRates{key→rate}, dryRun}` → `{month, period, rows[status new|create|replace|locked], imported, created, skipped}`, `listAttendance {month}` (+`rawSeconds`), `updateAttendance {id, hours, hourlyRate, pay?: number|null, note?}` → `{pay}` (pay equal to auto → stored as null), `deleteAttendance {id}`, `monthSummary {month}`, `markPaid {employeeId, month, paidAt, adjustment, note}`, `unmarkPaid`).
- Trend payload: `{granularity, from, to, topProducts[{name, amount}], totalAmount, totalQty, buckets[{key, from, to, label, amount, qty, directAmount, gridAmount, top: number[5], items[{name, qty, amount}]}]}`. Range caps: day ≤186 d, week ≤3 y, month ≤10 y. Week = Monday start; labels clipped to range.
- `tenantSalesReport` comparison period: whole months → previous same-count months; Jan-1 start → same dates last year; else preceding equal-length span.

### 2.5 Frontend state & data flow
- `src/providers/trpc.tsx`: `httpBatchLink` + custom `fetch` (credentials include; non-JSON → Chinese `Error`).
- `useAuth()` → `trpc.auth.me` (staleTime 5 min); logout `onSettled` clears cache + hard redirect.
- `TenantDashboard.tsx`: `useState month`, `useState gridCode`; `trpc.shop.myItems.useQuery({month, gridCode}, {placeholderData: prev})`; renders `<SalesTrend key={gridCode||"all"} source={{kind:"tenant", gridCode}} latestMonth={d.months[0]}/>` only if `d.analyticsEnabled`, else locked note.
- `SalesTrend.tsx` props `{ source: TrendSource; latestMonth: string|null; title?: string }`, `TrendSource = {kind:"tenant"; gridCode} | {kind:"shop"; scope; tenantId?; gridCode?}`. State: `g` ('day'|'week'|'month'), `range {from,to}` (via `recentRange(g, anchor)`; anchor = min(today, end of `latestMonth`)), `crumbs[]` (drill stack), `selected` bucket key, `showEmpty`, `showAllItems`. Two `useQuery`s (`myTrend` / `shopTrend`) toggled by `enabled`. `colorOf = useRef(Map<product, hex>)` keeps colour per product (8-slot palette `#2a78d6,#eb6834,#1baf7a,#eda100,#e87ba4,#008300,#4a3aa7,#e34948`, validated CVD ΔE≥9.1). Recharts `BarChart` (`isAnimationActive={false}`, `maxBarSize 24`, radius `[4,4,0,0]`) + `LineChart` (strokeWidth 2, dot r 4). `compact()` axis ticks `$10.5k`.
- `AnalyticsTab.tsx`: `useState scope`, `tenantId`, `gridCode`; tenant/grid selection forces `scope="grids"`; `salesDateRange` → `latestMonth`.
- `AppDialog.tsx`: module-level `enqueue`; `askConfirm(msg, {confirmLabel, danger})`, `askPrompt(msg, default, {inputType})`; `<DialogHost/>` in `App.tsx` (Radix AlertDialog, queue).
- `PosImport.tsx`: `useState saleDate/preview/done`; `importPosSales` dryRun → confirm.
- `GridWall.tsx`: `grid-flow-col grid-cols-10 [grid-template-rows:repeat(7,…)]`; cells are `<a href={whatsappLink(code)}>`; tooltip rendered only when active, aligned by column.

### 2.6 Testing workflow
- E2E scripts hit `http://localhost:3200`. Start a throwaway server:
  ```bash
  env DATABASE_URL= PORT=3200 PGLITE_DIR=memory:// SESSION_SECRET=test-secret-0123456789abcdef0123456789 DEMO_MODE=false OWNER_USERNAME=boss 'OWNER_PASSWORD=BossPass!2026' npm start
  node scripts/tenant-multigrid-test.mjs   # seeds chris (038+045), reads ~/2026ai POS CSVs
  node scripts/shop-trend-test.mjs && node scripts/tenant-analytics-approval-test.mjs && node scripts/tenant-trend-test.mjs   # order matters
  ```
- `scripts/loop-test.mjs <1|2|3|4>` needs a fresh PGlite dir per run and specific env per phase (phase 3 `DEMO_MODE=true`, phases 3/4 need `COOKIE_FILE`). **Always blank `DATABASE_URL`** so tests never touch Supabase.
- New scripts (each on a **fresh** server): `node scripts/ranking-test.mjs`, `lease-rent-test.mjs`, `statement-test.mjs`, `sales-hidden-test.mjs`, `rent-generate-test.mjs`, `sale-regrid-test.mjs`.
- **Fixture caveat**: `tenant-sales`, `tenant-multigrid`, `tenant-trend`, `tenant-analytics-approval`, `shop-trend` and `payroll` read specific POS/attendance CSVs from `~/2026ai/`; on the current Mac only some files exist (e.g. the Feb–Jun POS files are missing), so they cannot run there — that is an environment gap, not a failure.
- Results (2026-11-10 to 11-13): unit 136/136; new E2E ranking 20/20, lease-rent 26/26, statement 24/24, sales-hidden 19/19; onboarding 18/18 (re-run after the `sales.hidden` change).
- Results (2026-12-03): unit 156/156; renewal 37/37; re-run rent-generate, sale-regrid, sales-hidden, lease-rent, statement, ranking, onboarding, lease-edit, products 35/35, banner 17/17 — all pass; headless UI flow 06 開放 → tenant applies → 05 approves ($600) → tenant (375px) sees 已續約. `tenant-analytics-approval-test` and `tenant-multigrid-test` need `~/2026ai` fixtures (fail the same way on the previous commit).
- Results (2026-12-01): unit 140/140; rent-generate 10/10, sale-regrid 15/15; re-run sales-hidden 19/19, lease-rent 26/26, statement 24/24, ranking 20/20, onboarding 18/18, lease-edit 10/10; headless UI check of the 格仔 dropdown → tenant page. `assign-sales-test` needs the `~/2026ai` fixtures (missing on this Mac).
- Last run **before** the 2026-11 changes (not re-run since): facebook 31/31, products 35/35 (2026-11-06), banner 17/17, lease-edit 10/10, payroll 38/38, tenant-sales 16/16, assign 6/6, multigrid 6/6, trend 13/13, approval 12/12, shop-trend 13/13.

---

## 3. Next Steps & Pending Issues

### 3.1 Immediate actions (owner)
- [ ] **Connect Facebook** (Admin 15 shows the steps): Meta App (dev mode) → Graph API Explorer with `pages_show_list` + `pages_read_engagement` → extend token → `me/accounts` page token + id → Vercel env `FB_PAGE_ID`, `FB_PAGE_TOKEN`, `CRON_SECRET` (any long random string), optional `ANTHROPIC_API_KEY` → redeploy.
- [ ] **Product carousel**: Admin 14 → 編輯 a product → tick 「放入首頁熱銷產品」 (and set SEO name / description / photo); 最新商品 fill from Admin 15 「轉做商品」 once Facebook is connected (or tick 「放入首頁最新商品」 in Admin 14). Home shows nothing until at least one product is ticked.
- [ ] **Approve tenant analytics**: Admin 06 → Chris / test → 「批准開通」 (both currently `analyticsEnabled=false`).
- [x] ~~Import September POS~~ — done: production has 564 sales from 2026-06-29 to 2026-10-31 (333 product names). Import November when available.
- [ ] **Import September attendance** in Admin 10 (`~/2026ai/員工考勤_明細-日期 2026-09-01 10-00-00至2026-10-01 10-00-00.csv`): enter each new staff member's hourly rate in the preview. (2026-11: production now has 7 employees and 11 attendance rows.)
- [ ] MPF removed at owner's request — HK law generally requires MPF for employees employed ≥ 60 days (incl. part-time); confirm staff status with accountant.
- [ ] Re-import Feb–Jun POS month-by-month if monthly accuracy needed (currently all dated 2026-06-29).
- [ ] Create remaining tenants/leases; existing grid sales auto-assign on lease creation.
- [ ] Copy `backups/` to safe storage (contains password hashes; local only). Latest: `backups/gridbox-20261203-062636` (taken before the 2026-12-03 renewal deploy).
- [ ] Decide whether GitHub repo `daydaynew` should be **private**.
- [ ] Verify `MIN_WAGE_HKD` (42.1) against Labour Department.

### 3.2 Known issues / edge cases
| Issue | Origin / repro | Workaround / fix idea |
|---|---|---|
| `vercel deploy --prod` sometimes fails at once with `"message": "Not authorized"` **before uploading** (no deployment is created) | CLI 62.1.0, intermittent; hit twice in 2026-11 | just retry once — it worked both times. It failed both with and without the commits being pushed, so push order is not the cause. |
| A deployment shows `Blocked` in Vercel (reason in the red box on the deployment page, e.g. "commit email … could not be matched to a GitHub account") | Hobby plan verifies the commit author email against the GitHub account | use the GitHub noreply email: this repo has `git config --local user.email 106049509+marszzzzzzz@users.noreply.github.com`; do not retry blindly; no Pro upgrade needed |
| Monthly-statement payback = sales (rent not deducted) and payroll = 100% of sales are the owner's rules as understood on 2026-11-13 | `contracts/statement.ts` | change `PAYROLL_RATE_PERCENT` / the payback formula there; confirmed statements keep the rate they were saved with |
| Hash links other than `#products` (e.g. `/#pricing`) do not scroll on a cold load | page content renders after load | scroll once after Home has rendered |
| Login lockout is per Vercel instance | in-memory `Map` in `accountRouter.ts` | move to DB / Upstash for real enforcement |
| Request body ≤ ~4.5 MB on Vercel | Function limit | split large POS CSVs |
| POS files have no per-day dates | POS export format | export per month/day; charts concentrate on chosen date |
| Native `confirm/prompt` auto-cancelled in Claude in-app browser | Claude Browser pane | fixed via `AppDialog`; don't reintroduce `window.confirm` |
| Tenants see empty page | tenant account not linked (`tenants.userId`) or no lease covering sale dates | link in Admin 06; use 「立即重新配對」 |
| Supabase advisors WARN on `public` schema (legacy DDN tables, `btree_gist` ext, SECURITY DEFINER funcs) | pre-existing project | unrelated to `gridbox`; clean up if DDN legacy unused |
| `server/shopRouter.ts` has a stale duplicate JSDoc above `importPosSales` | old comment | delete old block |
| `mySales` / `mySummary` / `myTenantProfile` unused by UI | legacy | keep for tests or remove; `mySales` still returns notes |
| `TenantSalesTab` bar column narrow on small widths | layout | widen or move bar into separate row |
| Vercel MCP plugin not authenticated | `/mcp` not run | authorize `plugin:vercel:vercel` if MCP tools needed |
| GitHub MCP plugin fails ("Authorization header is badly formatted") | plugin config | re-auth; `gh` CLI works |
| `daydaynew/index.html` (sibling folder) is a separate legacy single-file localStorage app | original Kimi output | not deployed; ignore or archive |

### 3.3 Suggested next features
- Staff self-service shift entry; printable payslips.
- 「開始租格」 hero button → WhatsApp (currently → `/login`).
- Logo on login page / dashboard headers.
- Scheduled DB backups (cron) + off-site storage; Supabase Pro daily backups.
- Phase 2 roadmap (README): inventory, retail invoices, profit calculation.
- Persisted rate-limit + audit log for admin actions.
