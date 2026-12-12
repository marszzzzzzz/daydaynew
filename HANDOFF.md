# 交接文件：日日新格仔鋪

> 更新日期：2026-12-13 · 正式網站程式 commit：`5567143`（`main`）；未上線改動見下面「未上線嘅改動」
> 完整技術資料睇 [STATUS.md](STATUS.md)（今次已一併更新）。呢份只講而家去到邊、下一步做乜。

## 未上線嘅改動（branch `claude/affectionate-ritchie-u669wv`，2026-12-13）

正式網站仍然係 `main` 嘅 `5567143`。呢個 branch 有三個 commit 未合併、未上正式網站：

| Commit | 內容 |
|---|---|
| `1d9eef2` | 補返 impeccable skill 嘅字型索引（只影響開發工具） |
| `eb3ead4` | 介面易讀性同手機操作修正（8 項） |
| `e5906d0` | **商品 SEO 開放畀店員**：店員頁新增「05 商品 SEO」，店員可以改名、描述、價錢、相、首頁最新／熱銷／隱藏同熱銷次序；Facebook 帖「轉做商品」仍然只限店主 |

- Vercel 測試版 (Preview，要登入 Vercel 先睇到)：https://daydaynew-shop-fxubwd239-trizemars-projects.vercel.app 。⚠️ 測試版連住**正式資料庫**，只可以睇，唔好喺度改資料。
- 上線前要：店主確認、`npm run db:backup`（要 `.env`）、合併入 `main` 再用 CLI 部署。

## 一句總結

11 月新增嘅功能（銷售排行、租金確認、租戶月結單、隱藏銷售、輪播連結、上載相片修復）**全部已經上線**，而且正式資料庫已經有使用痕跡：4 張已確認月結單、4 筆被隱藏嘅銷售、3 件設咗類別嘅商品（未核實係正式定試用）。**Facebook 仍然未連接**（從未同步過）。程式方面冇緊急嘢，主要係店主核對數字同決定幾個計法。

## 而家正式網站嘅狀態（2026-11-24 只讀檢查）

| 項目 | 狀態 |
|---|---|
| 網站 https://daydaynew.trize.shop | 正常（200） |
| `/llms.txt` | 正常（200） |
| 自動同步網址，冇密碼 | 正確拒絕（401） |
| 首頁輪播 | 最新商品 2 件、熱銷產品 3 件（兩行都少過 4 件，所以靜止唔移動） |
| 商品 SEO 記錄 | 3 件，全部有類別 |
| Facebook 帖文 / 同步記錄 | 0 篇 / 從未同步；Vercel 環境變數 `FB_*`、`CRON_SECRET`、`ANTHROPIC_API_KEY` 上次（11-06）檢查係全部未加，之後未再核實 |
| POS 銷售 | 564 筆（333 個貨品名），最新到 2026-10-31；其中 4 筆被隱藏 |
| 租戶 / 租約 / 租金單 | 7 個租戶 / 11 份租約（9 份生效）/ 1 張租金單 |
| 已確認月結單 | 4 張（店主喺後台確認嘅，未核實係正式定試用；未問清楚唔好刪或者撤銷） |
| 員工 / 考勤 | 7 個員工 / 11 條考勤 |
| 資料庫 | Supabase，16 張 app 表（12-03 加咗 `lease_renewals`，已確認建立）（另有一張廢棄嘅空表 `showcase_settings`） |

## 2026-11 新增功能一覽

| 功能 | 位置 | 要知 |
|---|---|---|
| 輪播：最新商品（Facebook 帶入／後台剔）+ 熱銷產品（後台 14 揀） | 首頁、後台 14、15 | 有貨就自動出現，冇開關；少過 4 件唔移動。「去首頁睇 ↗」會捲到輪播 |
| 上載相片修復 | 後台 14 | 以前撳「上載相片」會先儲存、編輯框收起，相片就上載唔到。已修（`ActionButton` 預設類型） |
| 貨品排行 | 後台 12（走勢圖下面） | ① 銷量最多嘅貨品 ② 各類別最好賣。類別用後台 14 每件貨嘅「類別」，未設嘅歸「未分類」 |
| 租金確認 | 後台 05 每份租約「每月租金」 | 逐月顯示已確認／未收／未開單／免租，可以直接「確認已收」／「改回未收」 |
| 租戶月結單 | 後台 05 最底 | 揀租戶 + 月份 → 每格銷售、payroll、租金、payback；核對後「確認」存低（凍結），可以「撤銷」；有每租戶每月 payback 總數 |
| 隱藏銷售 | 後台 03「修改」→「隱藏」 | 租客頁面（明細、合計、月份選單、走勢圖）唔顯示；店主報表同月結單仍然計。只有店主可以改 |
| 改銷售嘅格仔（12-01） | 後台 03「修改」→ 格仔選單 | POS 分類唔係「NN格」（例如「old」）嘅貨會入咗直銷；改做某格之後按銷售日期嘅租約自動計入租戶，租客頁面即刻顯示。改備註文字冇用。已確認嘅月結單唔會變 |
| 開立租金單修正（12-01） | 後台 04 | 只開租約期內、唔係整月免租嘅月份；提示會講略過咗幾多份同原因 |
| 租客續約申請（12-03） | 後台 06 開放、租客頁面申請、後台 05 批 | 店主逐個租戶「開放」；租客撳「申請續約」（可留言、可取消）；店主喺 05「續約申請」定新租期／月租／按金再「批准」（開新租約，舊租約完結翌日開始）或「拒絕」（可寫原因）。同一格仔而家可以有前後腳兩份租約，但唔可以重疊；銷售按日期計入啱嗰份。總覽有待處理數 |

## 要店主確認嘅計法（我按理解實作，未必啱）

1. **月結單 payback = 該格該月銷售；租金只列出，唔扣。** Payroll = 銷售 × 100%（所以兩欄而家數字一樣）。如果 payback 其實要扣租金，改 `contracts/statement.ts` 一條公式。已確認嘅月結單會保留當時用嘅比例。
2. **免租：** 整個月都喺免租日數內、而且未開單嘅月份當 $0（免租）；部分月份唔按日數比例計。例：3 月 3 日起免租 84 日 → 3、4 月免租，5 月照收。
3. **隱藏嘅銷售仍然計入月結單**，所以租客頁面合計可能少過月結單嘅 payback。如果月結單唔應該計，要再改。
4. **確認收款日用今日（香港日期）**；要記其他日子，去後台 04 改。

## 已知問題（未修）

| 嚴重程度 | 問題 | 位置 | 修法 |
|---|---|---|---|
| 低 | 直接開 `/#pricing` 等網址唔會捲（只有 `#products` 修咗） | `src/pages/Home.tsx` | 首頁載入完成後，統一按網址 hash 補捲一次 |
| 低，只睇過程式碼 | 「熱銷」篩選加埋搜尋時用 ↑ ↓，只重排搜尋結果，次序可能撞 | `ProductsTab.tsx` `move()` | 搜尋中隱藏 ↑ ↓，或者傳完整名單 |
| 低，只睇過程式碼 | 熱銷揀超過 30 件，第 31 件起唔顯示，後台冇提示 | `server/productsRouter.ts` `BEST_SELLER_MAX` | 後台加提示 |
| 低 | 有月結單嘅租戶唔可以刪除（外鍵保護），店員頁面睇唔到「已隱藏」標籤 | 設計取捨 | 有需要先處理 |
| 環境 | 幾個舊嘅租客相關 API 測試（`tenant-sales`、`tenant-trend`、`shop-trend`、`payroll` 等）要讀 `~/2026ai/` 特定 POS／考勤檔，呢部 Mac 冇齊所以行唔到 | 測試資料 | 補返檔案先可以做回歸測試 |

## 下一步

**店主要做**
1. 核對月結單數字同上面第 1–3 點計法，話我知有冇要改。
1a. 想俾租客申請續約：後台 06「續約申請」逐個撳「開放」（預設全部未開放）。
2. 後台 14：熱銷揀 4 件或以上，輪播先會移動；其餘貨品逐件填「類別」，後台 12 嘅「各類別最好賣」先有意思（333 款貨品淨係 3 件有類別）。
3. 想自動帶最新商品：跟後台 15 步驟連接 Facebook（`FB_PAGE_ID`、`FB_PAGE_TOKEN`、`CRON_SECRET` 放入 Vercel，想用 AI 就加 `ANTHROPIC_API_KEY`，加完重新部署），再撳「立即同步」用真帖文驗收（從未做過）。
4. 決定 GitHub repo 係咪轉做私人：**而家係公開（PUBLIC）**，呢份文件亦喺入面。
5. 11 月 POS 已經開始匯入；分類係「old」等等入咗直銷嘅貨，如果其實屬於某個格仔，去後台 03 逐筆改格仔。

**開發者可以做（要店主同意先開始）**
- 修上面嘅已知問題；批量設定商品類別；後台 06 加「設定狀態」欄；tinyu 租約結束日期。

## 工作規則

- 同店主用廣東話溝通。
- Commit 用 conventional commits，**唔好加 Co-Authored-By 或者任何署名**。
- 先寫測試。瀏覽器測試只可以用 `localhost:3200`，動手之前要確認 `location.origin`。
- 正式資料庫只可以讀；改 schema 要透過 `db/ddl.ts`，部署後第一次有人開網站就自動執行，同時用 `db/migrations/0001_gridbox.sql` 保持同步（文件尾嘅 Supabase `REVOKE` 兩行要保留）。新增表要記得加入 `ALL_TABLES`（`db/schema.ts`）同 `scripts/backup-db.mjs` 嘅表清單。
- 部署之前跑 `npm run db:backup`。`backups/` 有密碼雜湊，只可以留喺本機。最新備份：`backups/gridbox-20261203-062636`。
- **唔好經手店主嘅 Facebook 權杖或者密碼**，叫店主自己放入 Vercel。加 Vercel 環境變數之前要先問。
- **Git 電郵：** 呢個 repo 已經設定 `git config --local user.email` 為 GitHub noreply 電郵（`106049509+marszzzzzzz@users.noreply.github.com`），**唔好改返 `trizemars@gmail.com`**。Vercel 免費計劃會核實 commit 作者電郵配對到 GitHub 帳戶，配對唔到部署會被攔住（狀態 `Blocked`）。唔需要升級 Pro。全域設定仍然係舊電郵，其他 repo 要自己留意。
- 部署：`vercel deploy --prod --yes`，大約 7 分鐘，部署前工作區要乾淨（`git status` 冇改動）。
  - 第一次即時報 `Not authorized`（連部署記錄都冇建立）：**原樣重試一次就得**，11–12 月出現過四次，重試都成功；未 push 同已 push 都試過失敗，所以同 push 次序冇關。
  - 部署狀態係 `Blocked`：去 Vercel 部署詳情頁睇紅框寫嘅原因，唔好盲目重試。
- 部署後驗證（只讀）：首頁同 `/llms.txt` 係 200、自動同步網址冇密碼係 401、正式網站程式檔 hash 同本機 `dist/public/index.html` 一致。
- 程式碼喺 `app/`。`daydaynew/` 同 `app.bak-sqlite-v2/` 唔係現行網站，唔好改。

## 本機測試

```bash
npm run build
```

```bash
env DATABASE_URL= PORT=3200 PGLITE_DIR=memory:// SESSION_SECRET=test-secret-0123456789abcdef0123456789 DEMO_MODE=false OWNER_USERNAME=boss 'OWNER_PASSWORD=BossPass!2026' npm start
```

```bash
node scripts/ranking-test.mjs
```

`DATABASE_URL=` 一定要留空，測試先唔會掂到 Supabase。**每個 API 測試腳本都要用全新嘅伺服器（重啟）行**，否則上一個腳本留低嘅資料會令結果亂。新增嘅腳本：`ranking-test.mjs`（20 項）、`lease-rent-test.mjs`（26）、`statement-test.mjs`（24）、`sales-hidden-test.mjs`（19）、`rent-generate-test.mjs`（10）、`sale-regrid-test.mjs`（15）、`renewal-test.mjs`（37）、`tenant-onboarding-test.mjs`（18）。單元測試 `npm test`（156 項）同 `npm run check`。Facebook 測試要額外環境變數，睇 `scripts/facebook-test.mjs` 文件頭。
