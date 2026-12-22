# 交接文件：日日新格仔鋪

> 更新日期：2026-12-22 · 正式網站程式 commit：`fd81cf6`（`main`）
> 完整技術資料睇 [STATUS.md](STATUS.md)。呢份只講而家去到邊、下一步做乜。

## 最新進度（2026-12-22 上線）

**「每月轉賬」已經上線**（12-22 09:29，`fd81cf6`，部署 `dpl_8Rq7bQRRbos7WaGuDkAovoF2u7XK`）。要退回就用上一版 `dpl_5FUj7SrLhf6CGiu86CEeXqrtQHnd`（`2297ecf`），新表留低唔影響舊版。

**上線核對（12-22，只讀）：** 首頁、`/login`、`/llms.txt`、`banner.current` 係 200，未登入攞轉賬資料同自動同步網址係 401，程式檔 `index-CdwYDRn0.js` 同本機 build 一致，冇錯誤紀錄。新表 `tenant_payouts` 已建立（RLS 開），資料行數同備份一樣（銷售 658、租約 12、租戶 7）。`npm test` 224/224。**未試：** 用店主帳號喺正式網站睇同記錄轉賬。

### 上一次上線（2026-12-21）

**以下改動全部已經合併入 `main` 並上線**（2026-12-21 00:42，部署 `dpl_5FUj7SrLhf6CGiu86CEeXqrtQHnd`）。上一版係 `5567143`（`dpl_2rdjphbt4GiyVy2UPudSy7HbNpYx`），要退回就用嗰個部署。

| Commit | 內容 |
|---|---|
| `1d9eef2` | 補返 impeccable skill 嘅字型索引（只影響開發工具） |
| `eb3ead4` | 介面易讀性同手機操作修正 8 項：新分頁列 `TabNav`、載入／錯誤狀態 `PageStatus`、淡字加深（`ochre-ink`、`tang-ink`）、表格內按鈕對齊（`.row-action`）、輸入框提示加「例如」、手機格仔牆只顯示編號、頁面延遲載入；加咗 14 個測試 |
| `e5906d0` | **商品 SEO 開放畀店員**：店員頁新增「05 商品 SEO」。`products.list/save/setImage/reorderBestSellers` 由 `adminQuery` 改做 `staffQuery`；Facebook 帖「轉做商品」（`facebook.applyProduct`）仍然只限店主；租客同未登入仍然被拒 |
| `2297ecf` | 登入管理同銷售匯入修正：登出會令嗰個帳號所有裝置一齊登出；銷售檔有任何一行錯就成個檔唔匯入，改好再匯入唔會重複；`users` 加 `sessionVersion` 欄（自動補上） |
| `20a5178`、`2231ff8` | 只改文件 |

店員改商品會**即刻**出現喺公開首頁（包括對外售價同首頁放邊件貨），唔使店主批；店員亦睇到全店每件貨嘅總銷量（睇唔到租戶收入或者租金）。如果店主想收緊（例如店員只可以改名、描述、相），要再改。

**測試結果（12-13）：** `products-test` 44/44、`facebook-test` 31/31、`npm test` 170/170、`tsc -b`、eslint、`node scripts/build-vercel.mjs` 全部通過。店員頁電腦同 375px 手機版：冇太淡嘅字、冇缺標籤嘅欄位、冇爆版。其他 `scripts/*-test.mjs` 今次冇重跑。

**上線核對（12-21，只讀）：** 首頁、`/login`、`/llms.txt`、`banner.current` 係 200，未登入係 401，程式檔 `index-BWfWh3A3.js` 同測試版一致，資料行數同備份一樣（銷售 658、租約 12、租戶 7）。`npm test` 203/203。上線前用最新備份喺記憶體資料庫試過還原同升級，行數冇變。**未試：** 用真帳號喺正式網站登入、登出同匯入；自動同步網址嘅 401 今次冇喺線上核對（只有本機測試）。

**上線之後：** 所有人要用原有密碼重新登入一次。

**Vercel 防火牆（12-21 發佈）：** 規則「Login rate limit」限制每個 IP 10 分鐘 30 次登入，超過會暫時擋住（429），最多等 10 分鐘。舖頭 Wi-Fi 入面所有人一齊計。睇規則：`vercel firewall rules list --expand --project daydaynew-shop --scope trizemars-projects`；有人登入唔到就先睇呢度。

⚠️ **Preview 嘅 `DATABASE_URL` 指住正式資料庫**，喺測試版改資料會直接改到正式網站，只可以睇。

**下次上線次序：** `npm run db:backup` → `vercel deploy --yes` 出測試版 → 核對 → `vercel deploy --prod --yes` → 做下面「部署後驗證」→ push `main`。呢個 repo 係公開嘅，所以修正類改動要先部署、後 push。

## Vercel 同 GitHub 對應（12-13 只讀查證）

| Vercel 項目 | 連住嘅 GitHub repo | 備註 |
|---|---|---|
| `daydaynew-shop`（正式網站 daydaynew.trize.shop） | `gridbox-shop`（`main`） | 正式部署一向用 CLI 由 `daydaynew` repo 出；**push 去 gridbox-shop `main` 可能會觸發自動部署舊程式**，小心 |
| `daydaynew-card-pool` | `daydaynew-card-pool` | 另一個項目 |
| `daydaynew-card-market`（Root Directory `card-market`） | `daydaynew-card-pool` | 程式其實喺 `daydaynew` 嘅 `claude/card-market` branch；之前成功嘅部署全部係 CLI 手動出。Git 自動部署會報「Root Directory "card-market" does not exist」。建議**斷開佢嘅 Git 連結**，未得店主同意，未改 |
| `timegrid`、`bizcards` | `daydaynew` | 正式版都跟 `main`：每次 push `main`，`timegrid` 會自動重新部署本項目嘅程式；`bizcards` 設咗只部署 `claude/bizcards` branch，其他會略過 |

`gridbox-shop`（私人 repo）係 10 月 2 號嘅舊 Next.js 版本（約 56 個 API、6 張表、用 public schema）；`daydaynew` 已經包晒佢嘅功能（約 122 個 API、16 張表、`gridbox` schema）。曾經建議喺 gridbox-shop 開 `daydaynew-latest` branch 放新程式，店主未答，未做。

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
| 每月轉賬（12-22 上線） | 後台 05 租約列表下面 | 每個租戶每月銷售總額（= 月結單 payback，唔扣租金），轉咗賬撳「記錄已轉賬」（日期可以揀，預設今日），撳錯可以「改回未轉賬」。只係記錄，唔會真係轉錢。記錄咗之後改銷售會顯示差額。冇對應租約嘅格仔銷售唔計入，只會喺底部提示。新表 `tenant_payouts`，部署後第一個請求自動建立 |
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
| 低 | 後台 03 銷售記錄「貨品名稱」欄喺 768–820px 闊度得 13px 闊，幾乎打唔到字 | `src/pages/admin/tabs/SalesTab.tsx` 表單排版 | 中等闊度改做換行或者縮窄其他欄 |
| 環境 | 幾個舊嘅租客相關 API 測試（`tenant-sales`、`tenant-trend`、`shop-trend`、`payroll` 等）要讀 `~/2026ai/` 特定 POS／考勤檔，呢部 Mac 冇齊所以行唔到 | 測試資料 | 補返檔案先可以做回歸測試 |

## 下一步

**店主要做**
1. 核對月結單數字同上面第 1–3 點計法，話我知有冇要改。
1a. 想俾租客申請續約：後台 06「續約申請」逐個撳「開放」（預設全部未開放）。
2. 後台 14：熱銷揀 4 件或以上，輪播先會移動；其餘貨品逐件填「類別」，後台 12 嘅「各類別最好賣」先有意思（333 款貨品淨係 3 件有類別）。
3. 想自動帶最新商品：跟後台 15 步驟連接 Facebook（`FB_PAGE_ID`、`FB_PAGE_TOKEN`、`CRON_SECRET` 放入 Vercel，想用 AI 就加 `ANTHROPIC_API_KEY`，加完重新部署），再撳「立即同步」用真帖文驗收（從未做過）。
4. 決定 GitHub repo 係咪轉做私人：**而家係公開（PUBLIC）**，呢份文件亦喺入面。
4a. 店員版「05 商品 SEO」已上線：試用後決定店員可以改幾多。
4b. 決定：斷開 Vercel `daydaynew-card-market` 嘅 Git 連結？喺 `gridbox-shop` 開 `daydaynew-latest` branch？
5. 11 月 POS 已經開始匯入；分類係「old」等等入咗直銷嘅貨，如果其實屬於某個格仔，去後台 03 逐筆改格仔。

**開發者可以做（要店主同意先開始）**
- 修上面嘅已知問題；批量設定商品類別；後台 06 加「設定狀態」欄；tinyu 租約結束日期。

## 工作規則

- 同店主用廣東話溝通。
- Commit 用 conventional commits，**唔好加 Co-Authored-By 或者任何署名**。
- 先寫測試。瀏覽器測試只可以用 `localhost:3200`，動手之前要確認 `location.origin`。
- 正式資料庫只可以讀；改 schema 要透過 `db/ddl.ts`，部署後第一次有人開網站就自動執行，同時用 `db/migrations/0001_gridbox.sql` 保持同步（文件尾嘅 Supabase `REVOKE` 兩行要保留）。新增表要記得加入 `ALL_TABLES`（`db/schema.ts`）同 `scripts/backup-db.mjs` 嘅表清單。
- 部署之前跑 `npm run db:backup`。`backups/` 有密碼雜湊，只可以留喺本機。最新備份：`backups/gridbox-20261222-012717`（檔名係 UTC 時間；16 張表、795 行，喺建立 `tenant_payouts` 之前）。
- **唔好經手店主嘅 Facebook 權杖或者密碼**，叫店主自己放入 Vercel。加 Vercel 環境變數之前要先問。
- **Git 電郵：** 呢個 repo 已經設定 `git config --local user.email` 為 GitHub noreply 電郵（`106049509+marszzzzzzz@users.noreply.github.com`），**唔好改返 `trizemars@gmail.com`**。Vercel 免費計劃會核實 commit 作者電郵配對到 GitHub 帳戶，配對唔到部署會被攔住（狀態 `Blocked`）。唔需要升級 Pro。全域設定仍然係舊電郵，其他 repo 要自己留意。
- 部署：`vercel deploy --prod --yes`，大約 7 分鐘，部署前工作區要乾淨（`git status` 冇改動）。
  - 第一次即時報 `Not authorized`（連部署記錄都冇建立）：**原樣重試一次就得**，11–12 月出現過四次，重試都成功；未 push 同已 push 都試過失敗，所以同 push 次序冇關。
  - 部署狀態係 `Blocked`：去 Vercel 部署詳情頁睇紅框寫嘅原因，唔好盲目重試。
- 部署後驗證（只讀）：首頁同 `/llms.txt` 係 200、自動同步網址冇密碼係 401、正式網站程式檔 hash 同本機 `dist/public/index.html` 一致。
- 程式碼喺 repo 根目錄（`/Volumes/Mars2/daydaynew`）。舊文件提過嘅 `app/`、`app.bak-sqlite-v2/` 喺呢個 checkout 唔存在。12-21 起 `.env` 同最新備份都喺呢度（兩樣都唔會上 git 或者 Vercel）；12-03 同之前嘅備份喺舊項目資料夾。⚠️ 有咗 `.env`，直接行 `npm run dev` 或者 `npm start` 就會連住正式資料庫，本機測試一定要加 `DATABASE_URL=`。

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

`DATABASE_URL=` 一定要留空，測試先唔會掂到 Supabase。**每個 API 測試腳本都要用全新嘅伺服器（重啟）行**，否則上一個腳本留低嘅資料會令結果亂。新增嘅腳本：`ranking-test.mjs`（20 項）、`lease-rent-test.mjs`（26）、`statement-test.mjs`（24）、`sales-hidden-test.mjs`（19）、`rent-generate-test.mjs`（10）、`sale-regrid-test.mjs`（15）、`renewal-test.mjs`（37）、`tenant-onboarding-test.mjs`（18）、`products-test.mjs`（44，包括店員權限）。單元同整合測試 `npm test`（203 項；`server/security.test.ts` 會自己開記憶體資料庫，唔使起伺服器）同 `npm run check`。Facebook 測試要額外環境變數，睇 `scripts/facebook-test.mjs` 文件頭。
