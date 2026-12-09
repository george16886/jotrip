# 🧳 TripKit 旅遊規劃

[![開始使用](https://img.shields.io/badge/🌐_開始使用-e2574c?style=for-the-badge)](https://george16886.github.io/tripkit/?new)
[![使用說明](https://img.shields.io/badge/📖_使用說明-2f80c9?style=for-the-badge)](https://george16886.github.io/tripkit/help.html)
[![贊助](https://img.shields.io/badge/☕_請作者喝杯咖啡-f6c453?style=for-the-badge)](https://portaly.cc/george16886/support)

全團共用的旅行 App：記帳分攤、每日行程、地圖、天氣、美食景點、行李清單、「給司機看」。

兩種存資料的方式，共用同一個網站：

| | Cloudflare 版（預設） | Google 試算表版 |
| --- | --- | --- |
| 建立 | 網站首頁填表，30 秒 | 複製範本試算表 → 選單 → 部署一次，約 3 分鐘 |
| 需要 | 什麼都不用 | Google 帳號 |
| 資料在 | 網站擁有者的 Cloudflare D1 | 使用者自己的雲端硬碟 |
| 旅行代號 `?trip=` | 12 碼英數字 | Apps Script 部署 ID（20 碼以上）或 `/exec` 網址 |
| 後端程式 | `worker/` | `apps-script/` |

**一般使用者不用碰這個 repo**：複製範本試算表 → 選單「🧳 旅行網頁 → 🚀 建立旅行網頁」→ 填表，就會拿到分享網址。詳細步驟在網站的 `help.html#own`。

> 📍 **地圖位置要準，最好貼 Google 地圖連結**：新增或編輯行程、住宿、美食景點時，在 Google 地圖找到那個地方 → 「分享」→ 複製連結，貼到「Google 地圖連結」或地址欄（`maps.app.goo.gl` 短網址也可以），就會精準到門牌。只打店名的話，小店常常只查得到在哪個鄉鎮。

「建立旅行網頁」建好分頁後，同一個對話框會帶著使用者到 Apps Script 按一次「部署」，把 `/exec` 網址貼回來（部署預設值來自 `appsscript.json` 的 `webapp`）。

> 為什麼不自動部署：用 Apps Script API 從試算表裡部署，需要在程式的 Google Cloud 專案啟用 API。複製試算表時 Google 自動建立的預設專案，一般使用者沒辦法啟用（實測錯誤：`Apps Script API has not been used in project … or it is disabled`）。

## 運作方式

```
朋友的手機 ──► TripKit 網站（GitHub Pages，大家共用一個）
                 │  ?trip=<部署 ID>
                 ▼
               每趟旅行自己的 Google 試算表 + Apps Script 網頁應用程式（存在使用者自己的雲端硬碟）
```

- 網站是純靜態檔案，不存任何人的資料；網址的 `?trip=` 決定要讀哪一份試算表的 `/exec`。
- 手機會記住上次開的旅行（`localStorage` 的 `tk-last-trip`），所以「加到主畫面」後不帶參數也能打開。
- 每趟旅行的快取、編輯密碼、行李打勾、「我是誰」都用 `tk:<ID 末 16 碼>:` 分開存。
- 城市座標、國家由 Apps Script 查 Google 地理編碼（存在指令碼屬性），網頁再依國家決定：
  - 當地貨幣和匯率（open.er-api.com）
  - 「給司機看」的語言和地址語言
  - 時區（Open-Meteo `timezone=auto`，日出日落用）
  - 南北半球、熱帶 → 頁首季節場景

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html`、`app.js`、`styles.css` | 網站本體；沒有旅行代號時顯示 TripKit 首頁 |
| `config.js` | 網站擁有者的設定（範本連結、範例旅行），以及解析 `?trip=` |
| `help.html` | 使用說明，含「做自己的旅行網頁」步驟 |
| `icons.js`、`scene.js`、`scene.css` | 插圖、依季節換的頁首場景 |
| `sw.js`、`manifest.webmanifest`、`icon.svg` | 加到主畫面、離線看上次的資料 |
| `apps-script/WebApi.gs` | 試算表 API（讀、寫、地理編碼）和範本產生器 |
| `apps-script/Setup.gs` | 試算表上方的「🧳 旅行網頁」選單：建立（含發布引導）、分享網址、更改密碼 |
| `apps-script/appsscript.json` | Apps Script 設定：時區、網頁應用程式預設以我執行、所有人可存取 |

## Cloudflare 版後端（`worker/`）

- Worker + D1。API 回應格式和 Apps Script 版一樣（`sheets` 是試算表格子），網頁不用分兩套。
- 寫入操作（set / append / insert / deleteRow / addSection / moveRow）在 `worker/src/ops.js`，行為照 `WebApi.gs` 的 `applyOp_`。
- 新旅行的範本在 `worker/src/template.js`（和 `setupTemplate` 同樣版面）。
- 編輯密碼存 `SHA-256(salt + 密碼)`；10 分鐘內錯 20 次就暫停。
- 地理編碼：先問網站擁有者部署的 Google 地點查詢服務（`geocoder/Geocoder.gs`，Apps Script 的免費 Google 地圖服務，Worker secret `GOOGLE_GEO_URL`、`GOOGLE_GEO_KEY`）；查不到或額度用完才用 OpenStreetMap Nominatim（限定旅行的國家、地址逐步放寬，每秒 1 次）。結果存 D1 共用。
- 自動刪除：每次存檔記下行程表最後一天（`end_date`，沒有日期就用最後修改日），每天台灣時間 03:00 的排程刪掉過了 30 天的旅行，也清掉半年沒用到的地點快取。網頁在旅程結束後會提醒下載備份。
- 防濫用：每個 IP 每天最多建 20 趟、全站每天 1000 趟；可以再開 Cloudflare Turnstile（`TURNSTILE_SITEKEY` + `TURNSTILE_SECRET`）。

部署：

```sh
cd worker
npx wrangler login
npx wrangler d1 create tripkit            # 把印出來的 database_id 填進 wrangler.toml
npx wrangler d1 execute tripkit --remote --file schema.sql
npx wrangler d1 execute tripkit --remote --file migrations/0001_end_date.sql   # 舊資料庫才需要
npx wrangler deploy                      # 把印出來的 https://tripkit-api.….workers.dev 填進 config.js 的 CF_API
```

本機開發：`npx wrangler d1 execute tripkit --local --file schema.sql`，再 `npx wrangler dev`。

## 網站擁有者：第一次架設

1. **GitHub Pages**：repo 的 Settings → Pages → Source 選 **GitHub Actions**。push 到 `main` 就會部署。
2. **範本試算表**：
   1. 開一份新的 Google 試算表 → 擴充功能 → Apps Script。
   2. 把 `apps-script/` 的三個檔案貼進去：`WebApi.gs`、`Setup.gs`、`appsscript.json`（建議，部署時的預設值會是對的）。要看到 `appsscript.json`，先到專案設定勾「在編輯器中顯示 appsscript.json」。
   3. 確認 `Setup.gs` 的 `TK_SITE` 是網站網址。
   4. 函式選單選 `tkMakeTemplate` → 執行，會建好「👋 開始」說明頁。
   5. 試算表右上「共用」→ 知道連結的任何人可以**檢視**。
3. 把範本的「建立副本」連結填進 `config.js` 的 `TEMPLATE_COPY_URL`：`https://docs.google.com/spreadsheets/d/<範本 ID>/copy`
4. 首頁的「先看範例旅行」（`?demo`）完全在瀏覽器裡跑（`demo.js` 用 `worker/src/template.js`、`ops.js` 產生範例和套用修改），不需要後端；不想顯示就把 `config.js` 的 `DEMO` 改成 `false`。

## 更新程式碼

- **網站**（`app.js` 等）：push 就好，所有旅行馬上用新版。`?v=` 在部署時換成 commit SHA。
- **Apps Script**：已經複製出去的試算表不會自動更新。改 `WebApi.gs` 時要保持向下相容：
  - 網頁不能依賴新欄位才能運作。
  - `doGet` 回傳的 `kit` 是 API 版本，網頁可以用它判斷舊試算表。
- **範本試算表的 Apps Script**：用 `node tools/deploy.js` 把 `WebApi.gs`、`Setup.gs` 推到範本，之後新複製的試算表就是新版。
  - 第一次要先做：到 <https://script.google.com/home/usersettings> 開啟「Google Apps Script API」，執行 `npx @google/clasp@2.4.2 login`（憑證存在家目錄的 `.clasprc.json`，不要 commit），再把 `deploy.example.json` 複製成 `deploy.json`（已在 `.gitignore`），填範本的 Script ID（Apps Script →「⚙️ 專案設定」→ ID）。
  - 日常用語的句子在 `worker/src/phrases.js`，改了先跑 `node tools/sync_phrases.js` 同步到 `WebApi.gs`。
  - 建議行李清單在 `worker/src/packlist.js`，改了先跑 `node tools/sync_packlist.js` 同步到 `WebApi.gs`。
  - 會先跑 `tools/test.js`，不過就不部署。線上的 `appsscript.json` 會保留；跟 repo 的不一樣時會提醒。
  - 線上有 repo 沒有的程式檔時會先停下來列出來（push 會刪掉它們），要留的加進 `deploy.json` 的 `"keep"`，可以刪的話加 `--force`。
  - 不會動到觸發條件、指令碼屬性和試算表內容。部署和 `git push` 是兩件事。
- **Cloudflare 版後端**：在 `worker/` 執行 `npx wrangler deploy`。

## 安全與隱私

- 知道網址的人能讀行程；寫入需要編輯密碼。不要寫護照號碼、訂位代號、信用卡資料。
- **Cloudflare 版**：資料存在網站擁有者的 Cloudflare D1。密碼只存雜湊。旅程最後一天過後 30 天自動刪除；之前可以在「更多」頁下載備份或刪除整趟旅行。
- **Google 試算表版**：資料存在每個使用者自己的 Google 雲端硬碟，網頁應用程式以試算表擁有者身分執行，密碼存在指令碼屬性 `EDIT_TOKEN`。不會自動刪除；要停止分享：Apps Script → 部署 → 管理部署作業 → 封存。

## 贊助

TripKit 免費、沒有廣告、不用註冊。覺得好用的話，歡迎 [☕ 請作者喝杯咖啡](https://portaly.cc/george16886/support)，贊助會用在網站維護和開發新功能。

網站每一頁最下方也有贊助按鈕，網址設定在 `config.js` 的 `SPONSOR_URL`。
