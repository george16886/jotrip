# 🧳 JoTrip 旅遊規劃

[![開始使用](https://img.shields.io/badge/🌐_開始使用-e2574c?style=for-the-badge)](https://george16886.github.io/jotrip/?new)
[![使用說明](https://img.shields.io/badge/📖_使用說明-2f80c9?style=for-the-badge)](https://george16886.github.io/jotrip/help.html)
[![贊助](https://img.shields.io/badge/☕_請作者喝杯咖啡-f6c453?style=for-the-badge)](https://portaly.cc/george16886/support)

全團共用的旅行 App：一個網址分享給大家，手機打開就能一起看、一起改。

- **記帳分攤**：誰付了什麼、怎麼分，自動算出誰該給誰多少、要轉幾筆才結清，換算當地貨幣。分類可以自己加；大家同時記帳也會記進選的分類，不會蓋掉別人的帳或分類標題。記帳貨幣每趟旅行自己選（台幣、港幣、澳幣、美元、歐元…，在「更多」頁的「記帳貨幣」改），不是台灣人也能用。
- **每日行程**：日期切換、時間軸、今晚住宿、今日地圖、天氣、日出日落。
- **交通**：一天可以有好幾段，寫「A → B」就能一鍵開 Google 地圖查路線；租車好幾天會提醒取車、還車，附自駕提醒；「租車 A → B」合併好幾天時，路線只放第一天，之後幾天寫「第 k / n 天」，列印也只印一次。
- **住宿**：選住幾晚，一次填好訂房網址、地址、人數、總價；貼 Google 地圖連結會自動帶出地址。延長時可以把下一間延後。
- **航班、誰先回家**：在航班寫上誰搭這班，每天顯示誰今天回家、誰還在旅行。
- **一鍵記帳**：住宿和交通費按「💰 記到帳上」，日期、項目、金額、連結都帶好，分攤只選那天還在的人。
- **美食景點**：分類、地區篩選、地圖，當地語言的店名和地址。
- **行李清單**：依目的地和季節建議的物品、「須採購」、每個人在自己手機打勾；最上面有「出發前要辦」（Visit Japan Web 之類）。
- **給司機看**：用當地語言顯示「請載我到這個地址」。
- **日常用語**：依目的地帶入 11 句常用語，日、韓、泰、廣東話附羅馬拼音；點一句打開單字卡，大字給店員看，左右滑換句子，也能用手機內建語音唸出來。按卡片右上角「＋ 新增」自己加句子，只要打中文，當地語言、英文、拼音用 AI 帶入。
- **備註**：提醒和連結，按卡片右上角「＋ 新增」就能加，不用進編輯模式；手機上長按拖曳排序。
- **分享圖、列印**：把一天或整趟行程做成 IG 限時動態／貼文的圖，或排成 A4 黑白版面存 PDF。
- **分享到行程共享平台**：「更多」頁按「🌏 分享到 createjotrip.com」，預覽後把行程公開給大家參考、收藏、複製；成員名字、記帳、航班、價格、住宿地址、確切日期都不會公開，之後可以更新或下架。按「🔐 存到我的帳號」存到 createjotrip.com 的帳號，或另外存「管理碼」，換手機也能管理。刪除旅行時可以勾選一起下架。首頁的「還沒想好去哪裡？」可以直接去平台逛別人的行程。
- **複製別人的某一天**：在 createjotrip.com 的行程頁按某一天的「加到我的旅行」，選自己的旅行和日期（加一天或放進現有的某一天），連同那天地區的美食景點一起加進來（兩種版本都可以）。
- **六種外觀**：經典、繪本風、像素風、素描風、手繪風、梵谷風，可以設定整趟旅行的預設，每個人也能在自己手機另外選。
- **上面的小條**：往下滑時顯示大家最新記的一筆帳、行程總覽的倒數天數或今天在哪裡、每天的主題和天氣、打包進度。按一下換日期、跳到別的分類或展開篩選，手機和電腦都有。換分頁會記住每一頁滑到哪裡，再點一次目前的分頁回到最上面。
- **手機手勢**：在卡片或空白處左右滑換分頁；行程項目右滑完成、左滑刪除（可以復原）、長按編輯、長按拖曳排序。
- **存檔看得到**：改了東西，畫面上方顯示「儲存中…」，存好變成「✓ 已存好」，太慢或沒網路也會寫出來；存的時候可以繼續用。新增的記帳、行程、美食景點、日常用語、行李按下去就出現，標著「儲存中」，存好才能改。
- **加到主畫面**：像 App 一樣打開；沒網路時看上次的資料，改的東西先留在手機，有網路再自動存（新增、刪除住宿、交通、航班，和改住幾晚、租車天數要有網路）。

不想先建立旅行的話，可以 [先看範例旅行](https://george16886.github.io/jotrip/?demo)。

> createjotrip.com 是另一個網站（行程共享平台），程式不在這個 repo。JoTrip 的網址還是 https://george16886.github.io/jotrip/ 。
>
> 「更多」頁有「🌏 分享到 createjotrip.com」，把行程發布到平台，公開網址是 `https://createjotrip.com/t/<代號>`。按鈕要 `config.js` 的 `SHARE_API`（`https://createjotrip.com/api`）有填才會出現，範例旅行不顯示，要輸入過編輯密碼才能分享。分享時只送每天的區域、主題、行程、交通、住宿是第幾天到第幾天和美食景點，行李、日常用語（含拼音）、備註要勾選才送；成員名字換成「旅伴」，飯店名稱、地址換成「飯店」（可以選擇公開飯店名稱），記帳、航班、價格、確切日期、旅行網址都不送。發布前一定先看平台整理過的預覽，預覽的「發布」按鈕上方連到平台的使用條款（`/terms`）和隱私說明（`/privacy`）。公開代號和管理密碼只記在發布的那支手機（`SHARE_KEY`，不寫進旅行資料），之後可以更新或下架。給使用者看的是「管理碼」`代號.管理密碼`。換手機有兩條路：
> - 「🔐 存到我的帳號」：新分頁打開 `/mine#claim=<管理碼>`，放在 `#` 後面不會送到伺服器，平台請使用者登入、確認。
> - 「已經分享過？貼上管理碼」：這台裝置沒記過時才出現。用 `GET /api/shares/<代號>` 帶 `Authorization: Bearer <管理密碼>` 檢查（403 `bad_manage` 密碼不對，403 `hidden` 被平台下架，404 不見了），給使用者看過公開行程的名稱才記下來。名稱和暱稱用平台的，飯店不公開、備註不勾，不會自動更新（伺服器不知道它原本是哪趟旅行）。
> - 更新、下架收到 `bad_manage`（在平台換了新的管理碼）時，請使用者貼新的，不刪掉 `SHARE_KEY`。
> - 首頁的「還沒想好去哪裡？」卡片（`showLanding`）：連到 `shareSite()`（從 `SHARE_API` 算出來），同一個分頁打開；平台的「複製整套」「加到我的旅行」會再連回來。`SHARE_API` 空白就不顯示。
> - 刪除旅行（`deleteTrip`）：這台裝置有 `SHARE_KEY` 的話，問要不要一起下架（預設打勾）。旅行真的刪除成功（`j.deleted`）後、清掉 `NS` 開頭的 `localStorage` 之前，才送 `DELETE /shares/:id`（`not_found` 算成功），編輯密碼打錯時平台上的不動。不下架或下架失敗時，先顯示管理碼和「存到我的帳號」，按了才回首頁。沒有 `SHARE_KEY` 時提醒分享過要另外下架。自動刪除（旅程結束 30 天）不會動平台上的行程。
>
> 「複製某一天」：平台的「加到我的旅行」打開 `?import=<公開行程代號>&day=<第幾天>`，`config.js` 看到 `import` 就不打開上次那趟，改顯示接收畫面（`showImport`）。兩種版本都可以（`impTrip` 跟 `config.js` 一樣只認 12 碼代號、部署 ID、script.google.com 的 `/exec`，編輯密碼只送到這些網址）。寫入前用 `worker/src/ops.js` 在瀏覽器模擬一次算出每一格的位置（`importOps`），行程表一律用 `set` 帶 `old: ''`，不蓋掉別人剛寫的；加一天失敗時 Worker 會擋下沒有日期那欄的寫入。交通不夠格子會在最後一段的 Price 前插入空白列；跨天合併的格子（租車）不寫。美食景點放進同名分類，沒有就在最後新增，沒分類的放「其他」。打開過的旅行記在 `localStorage` 的 `tk-trips`（以前打開過的 Cloudflare 版從 `tk:<代號>:data` 找回來）。平台的程式依賴範本的標籤（區域、路上交通、Price (NT$)、住宿、行程）和美食景點的標題列，要改的話先跟 createjotrip 那邊說。
>
> - **Google 試算表版**：用同樣的 `set`、`insert`、`days` 和批次代號，`WebApi.gs` 不用改。`kit` 6 以前的試算表不認得 `days`、沒有 `dayGone_`，所以不能加一天，送出前就擋下。公式格算不出來時讀到的是空白，寫進去會被擋（「這格是公式」），照試算表的原因告訴使用者。
> - **沒收到回應**：每一批在第一次送出前就決定好批次代號（`st.pending`），「再送一次」用同一批、同一個代號，伺服器回 `dup` 算成功，不會多加一天。`kit` 6 以前的 Google 試算表可能不認得批次代號，所以不重送，重新讀取，請使用者先看。剛輸入的密碼記在 `st.token`，再送一次不用再問。
> - 寫好存進手機暫存前，拿掉 `sheetUrl`；回應沒有 `kit` 時沿用讀取時的。

## 兩種存資料的方式

兩種共用同一個網站，讀寫格式一樣，平常用起來也一樣：記帳、行程、住宿、交通、航班、美食景點、行李、日常用語（單字卡、自動帶入）、地圖、天氣、外觀、離線補存、分享圖和列印兩種都有。**不確定就用 Cloudflare 版**；想把資料放在自己的雲端硬碟、長期保留，或想直接用試算表編輯，再選 Google 試算表版。

| | Cloudflare 版（預設） | Google 試算表版 |
| --- | --- | --- |
| 建立 | 網站首頁填表，30 秒，手機也行 | 複製範本試算表 → 選單 → 部署一次，約 3 分鐘，建議用電腦 |
| 需要 | 什麼都不用 | Google 帳號 |
| 資料在 | 網站擁有者的 Cloudflare D1 | 使用者自己的雲端硬碟 |
| 保留多久 | 旅程最後一天過後 30 天自動刪除 | 不會自動刪除 |
| 刪除旅行 | 「更多」頁；分享到平台過可以一起下架 | 自己刪試算表；JoTrip 沒辦法提醒，平台上的行程要自己先下架 |
| 編輯方式 | 只能在網頁 | 網頁，或直接改試算表 |
| 改日期、加減天數 | 「更多」頁「📅 改日期、加減天數」 | 一樣在「更多」頁（`kit` 6 以上），或直接改「行程表」第 1 列 |
| 改成員名字、加減成員 | 「更多」頁「👥 改名字、加減成員」，分攤和航班的 👤 一起改 | 一樣在「更多」頁（`kit` 6 以上），試算表的公式也會更新；直接改試算表的話，分攤、航班的 👤 和公式要自己跟著改 |
| 成員名字 | 中間可以有空白 | 中間不能有空白（分攤公式用空白分開名字）；`記帳` 的欄位排法跟範本不同時，網頁上不能改成員 |
| 改旅行名稱 | 「更多」頁「🏷️ 改旅行名稱」 | 一樣在「更多」頁（`kit` 5 以上），或直接改試算表的檔名 |
| 換編輯密碼 | 「更多」頁，要輸入舊密碼；忘記就救不回來 | 一樣在「更多」頁（`kit` 7 以上），要輸入舊密碼；或從試算表選單改，不用舊密碼，忘記也能改 |
| 密碼連續打錯 20 次 | 打錯的那個網路暫停 10 分鐘；同一趟旅行累計 100 次才全部暫停 | 整趟旅行暫停 10 分鐘（Apps Script 看不到 IP） |
| 分享到 createjotrip.com | 「更多」頁 | 一樣，輸入過編輯密碼就能分享 |
| 接收別人的某一天（`?import=`） | 可以 | 可以；`kit` 6 以前的試算表只能放進現有的某一天 |
| 住宿「從上一站約多久」 | 沒有 | 有（`Travel.gs` 的公式） |
| 查地點 | 先用 Google 地圖，查不到再用 OpenStreetMap；先找旅行的國家，跨國行程再找其他區域所在的國家；同一個 IP 每天有次數上限 | 用自己試算表的 Apps Script 查 Google 地圖；同名的先選旅行的國家，別國也查得到 |
| 拿到新功能 | 自動 | 網頁自動更新；需要新版 `WebApi.gs`、`Travel.gs` 的功能，舊試算表要自己換 |
| 旅行代號 `?trip=` | 12 碼英數字 | Apps Script 部署 ID（20 碼以上）或 `/exec` 網址 |
| 後端程式 | `worker/` | `apps-script/` |

給使用者看的比較在 `help.html#compare`，功能有增減時兩邊要一起改。

**一般使用者不用碰這個 repo**。Google 試算表版的步驟是：複製範本試算表 → 選單「🧳 旅行網頁 → 🚀 建立旅行網頁」→ 填表，就會拿到分享網址。詳細步驟在網站的 `help.html#own`。

> 📍 **地圖位置要準，最好貼 Google 地圖連結**：新增或編輯行程、住宿、美食景點時，在 Google 地圖找到那個地方 → 「分享」→ 複製連結，貼到「Google 地圖連結」或地址欄（`maps.app.goo.gl` 短網址也可以），就會精準到門牌。只打店名的話，小店常常只查得到在哪個鄉鎮。

## 運作方式

```
朋友的手機 ──► JoTrip 網站（GitHub Pages，大家共用一個，純靜態檔案）
                 │  ?trip=<旅行代號>
                 ├──► Cloudflare 版：Worker + D1（網站擁有者的帳號）
                 └──► Google 試算表版：每趟旅行自己的試算表 + Apps Script 網頁應用程式
```

- 網站不存任何人的資料；網址的 `?trip=` 決定要讀哪一份資料（12 碼是 Cloudflare 版，其他是 Apps Script）。
- 兩種後端回應的格式一樣（`sheets` 是試算表格子），網頁只有一套。
- 手機會記住上次開的旅行（`localStorage` 的 `tk-last-trip`），所以「加到主畫面」後不帶參數也能打開。
- 每趟旅行的快取、編輯密碼、行李打勾、「我是誰」、自己選的外觀、卡片順序都用 `tk:<ID 末 16 碼>:` 分開存在手機上。
- 城市座標和國家由後端查（Google 試算表版用 Apps Script 的地理編碼，Cloudflare 版見下面），網頁再依國家決定：
  - 當地貨幣和匯率（open.er-api.com）
  - 「給司機看」和日常用語的語言
  - 時區（Open-Meteo `timezone=auto`，日出日落用）
  - 南北半球、熱帶 → 頁首季節場景、建議行李
- 當地語言的店名、地址、日常用語標成 `translate="no"`，用瀏覽器翻譯時不會被翻掉。
- 日常用語的「唸出來」用瀏覽器內建的 `speechSynthesis`，不用後端；裝置沒有那個語言的語音就在單字卡裡說明。
- 資料、匯率、地點載入完會重畫整頁（游標在輸入框裡時先等著）。新的新增表單要用 `keepDraft(key, 輸入框)` 記住打到一半的字，送出或關掉時 `drafts.delete(key)`，不然重畫後字會不見。
- 對話框用 `uiDialog`：要檢查輸入的話給 `check`，回傳 `{ msg, at }` 就不關掉、原因寫在 `at` 那格下面（沒給 `at` 就寫在按鈕上面）、保留打好的字。
- 會插入、刪掉列或改合併儲存格的動作（新增、刪除住宿、交通、航班，改住幾晚、租車天數），送出前先 `await freshData()` 拿最新的表；拿不到就不做，免得別人剛加過列、寫到別的地方。
- 存檔（`app.js` 的 `flush`）：每一批修改有自己的代號（`batch`）。網路斷掉，或伺服器回 5xx、429、409，就留在手機用同一個代號重送，後端認得代號，不會存兩次；密碼不對就請使用者重新輸入再送；其他錯誤當成被拒絕，不重送，重新載入正確的內容。
- 「更多」頁最下面的按鈕在 `footTools()`，分三組；要加按鈕就在那一組多寫一個 `footTool(圖示, 文字, 網址或函式)`，沒有按鈕的組不會出現。一組最多 4 個，外框沿用 `.help-link`，會跟著外觀變。
- 存檔狀態用 `setSaveState` 顯示在畫面上方的 `#savePill`。新增、刪除要讓畫面馬上反應：排進佇列後用 `appendLocal`、`setLocal` 或 `deleteRowNow` 先改手上的資料，再呼叫 `render()`；新增一整列（`insert`）用 `insertNow`，它照後端的 `findTargetRow` 找同一個位置，存好前標「儲存中」、不能改。後端找位置的規則改了，`insertNow` 要一起改；不要用 `safeRender()`，游標還在輸入框裡時它會先等著。
- 手機鍵盤：輸入框的字在手機上一律 16px 以上（小於 16px 時 iOS 會放大整頁）；`--kb`、`--vvh`、`--vvt` 是鍵盤高度和看得到的範圍，打字時 `body.typing` 會收起分頁列。彈出視窗的變暗層是 `body::after`，不要在視窗上另外加背景色。
- 往下滑時上面的小條用 `miniBar(文字, 右邊的字, 要跳去的地方)`，每一頁回傳的第一個東西就是它；文字可以是 `[字, 節點]`（右邊固定放天氣）。行程總覽的小條是 `overviewMini(P)`，跳到 `.overview [data-card=…]`，沒有那張卡片的按鈕畫完後藏起來。美食景點的小條會展開篩選卡片，換條件要用 `refilter()`，不要直接 `render()`。手機和電腦都有，電腦版停在分頁列下面。記帳的「最新一筆」：試算表沒有輸入時間，所以每次拿到資料時用 `expSigs`（項目|日期|同名同日期第幾筆，不含金額）比對，新出現的記下這支手機第一次看到的時間（`SEEN_KEY`），取最晚的；第一次打開時全部當成舊的，用日期最晚、同一天最下面的一筆。
- 左右滑換分頁只在手機（touch）：`goTab(view)` 換頁；行程項目、日期列、地圖、輸入框、表單、編輯模式和沒有分頁列的畫面不算。滑到一半畫面重畫時，事件只會送到已經不在頁面上的元素，所以 touchstart 時在那個元素上也掛了轉接。
- 天氣（Open-Meteo）：`loadWeather()` 每次拿到資料都會叫（內容沒變也會），只抓還沒有的、或超過 3 小時的城市（`state.weather[城市].at`）；同時只跑一輪，跑的時候又被叫就跑完再一輪。打開那次網路不穩沒抓到，下次自動更新會補上。 城市座標（`geocodeFetch`）也會在自動更新時補查；查座標失敗（連不上、回錯誤、舊版 Apps Script 不會查）就停 30 分鐘（`geoPauseUntil`），免得每個開著網頁的人每 3 分鐘打一次後端，按右上角 ⟳ 會馬上再試。後端一直說還有、卻一個都沒給時，最多問 6 次就停。
- 可以左右滑的日期列用 `keepChips(列, 選擇器, 選中的日期)`，重畫後才不會跳回最左邊。

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html`、`app.js`、`styles.css` | 網站本體；沒有旅行代號時顯示 JoTrip 首頁 |
| `config.js` | 網站擁有者的設定（範本連結、Cloudflare API、Turnstile、範例旅行、贊助連結），以及解析 `?trip=` |
| `demo.js` | 範例旅行（`?demo`）：在瀏覽器裡用 `worker/src` 的範本和修改邏輯，不需要後端 |
| `share.js`、`print.js` | 分享圖、列印 / 存 PDF |
| `ehon.css`、`pixel.css`、`sketch.css`、`hand.css`、`gogh.css` | 繪本風、像素風、素描風、手繪風、梵谷風主題（經典是 `styles.css`） |
| `icons.js`、`scene.js`、`scene.css` | 插圖、依季節換的頁首場景 |
| `help.html` | 使用說明，含「做自己的旅行網頁」步驟 |
| `sw.js`、`manifest.webmanifest` | 加到主畫面、離線看上次的資料 |
| `icon.svg`、`apple-touch-icon.png`、`icon-512.png` | 主圖示（行李箱寶寶站在地球上）：主畫面、分享用；PNG 給 iPhone（不吃 SVG）和 Android |
| `icon-spring.svg` 等四季 | 分頁小圖示，`scene.js` 跟著頁首季節換；全部圖示都由 `node tools/make_icons.js` 產生，不要手改 |
| `og.png` | 連結貼到 LINE、Threads 等 App 時的預覽圖（1200×630），由 `node tools/make_og.js` 截範例旅行產生；標題和說明寫在 `index.html`、`help.html` 開頭的 `og:` 標籤，每趟旅行都一樣，不會露出行程內容。不要加 `og:url`：有些 App 可能會把旅行連結當成首頁 |
| `sitemap.xml` | 給搜尋引擎的網址清單（首頁、使用說明、範例旅行），已在 Google Search Console 提交；各趟旅行的網址是私人的，不要放進來。`index.html` 裡的 `google-site-verification` 是 Search Console 的驗證標記，刪掉會被取消驗證 |
| `worker/` | Cloudflare 版後端（見下面） |
| `apps-script/WebApi.gs` | 試算表 API（讀、寫、地理編碼）和範本產生器 |
| `apps-script/Setup.gs` | 試算表上方的「🧳 旅行網頁」選單：建立（含發布引導）、分享網址、更改密碼 |
| `apps-script/Travel.gs` | 行程表住宿那一列的 `=GOOGLEMAPS_DURATION()`：用 Google 地圖算從上一站到這間住宿多久（網頁的「從上一站約…」） |
| `apps-script/appsscript.json` | Apps Script 設定：時區、網頁應用程式預設以我執行、所有人可存取 |
| `geocoder/Geocoder.gs` | 網站擁有者部署的 Google 地點查詢服務，給 Cloudflare 版用 |
| `tools/` | 開發工具（見「更新程式碼」） |
| `.github/workflows/deploy.yml` | push 到 `main` 時部署 GitHub Pages |
| `TODO.md` | 待辦和做過的點子 |
| `promo/` | 宣傳素材：Threads 串文、影片和重錄腳本（不會部署） |
| `reference.md` | 設計參考（SlowMate、繪本風的原始提示詞） |

### 同一份資料，好幾個地方用

| 資料 | 唯一來源 | 也用在 |
| --- | --- | --- |
| 新旅行的範本 | `worker/src/template.js` | Cloudflare 建立旅行、範例旅行；`WebApi.gs` 的 `setupTemplate` 是同樣版面（手動維持） |
| 建議行李清單 | `worker/src/packlist.js` | 上面兩個、行李頁「補上建議」、`WebApi.gs` 的 `TPL_PACK`（`tools/sync_packlist.js` 產生） |
| 日常用語 | `worker/src/phrases.js` | 上面兩個、更多頁「帶入常用語」、`WebApi.gs` 的 `TPL_PHRASES`（`tools/sync_phrases.js` 產生） |
| 日常用語的語言 | `worker/src/phrases.js` 的 `LANGS`、`COUNTRY_LANG` | 加一種語言時也要加：唸出來（`app.js` 的 `SPEAK_LANG`）、自動帶入（`worker/src/translate.js` 的 `NAMES`，有拼音的再加 `ROMAN`） |
| 寫入操作 | `worker/src/ops.js` | Cloudflare 版、範例旅行；`WebApi.gs` 的 `applyOp_` 要有一樣的行為（手動維持） |
| 建立旅行的外觀、記帳貨幣選單 | `app.js` 的 `createTripForm` | `Setup.gs` 的 `TK_THEMES`、`TK_CURRENCIES`、`TK_TZ_CUR`（手動維持，`tools/test.js` 會檢查） |
| 出發前要辦 | `worker/src/template.js` 的 `PREP` | `WebApi.gs` 的 `TPL_PACK.PREP`（`tools/sync_packlist.js` 產生）；`app.js` 的 `PREP` 手動維持，`tools/test.js` 會檢查 |

`worker/src` 的這些模組網頁也會載入（`index.js`、`translate.js` 只有 Worker 用），所以 `deploy.yml` 和 `sw.js` 的檔案清單都要有它們。

## Cloudflare 版後端（`worker/`）

- Worker + D1，入口是 `worker/src/index.js`，資料表在 `worker/schema.sql`。
- 編輯密碼存 `SHA-256(salt + 密碼)`；10 分鐘內錯 20 次就暫停。「更多」頁可以換（要舊密碼，`action:'password'`）；忘記就救不回來。其他手機的舊密碼失效後，網頁會留著沒存到的修改，請使用者輸入新密碼再補存。
- 改成員（`op:'member'`，一次改完名字列、分攤欄、航班的 👤）：加減成員會移動「記帳」後面的欄位，所以每次都記在 `記帳` 的 `mlog`（最近 50 次）和 `mver`（總次數）。網頁寫記帳時帶 `mv`（照第幾版成員寫的），版本舊的由 `ops.js` 的 `rebase` 換算成現在的欄位，離線時記的帳才不會記到別人頭上。`mv` 只換算欄位，不管列號。
- 列號也可能是舊的（別人剛在上面插了或刪了一列）：記帳的 `insert`、`moveRow` 帶 `section`（分類名稱），`ops.js` 的 `sectionRange` 照現在的分類位置找；找空位時連要寫的格子和 A 欄也要是空的（`guardCols`，「物品」除外），不會蓋掉分類標題或別人的資料。規則跟 `WebApi.gs` 一樣。
- 重送不重複：`trips.last_batch` 記最近 200 次存檔的代號（新的在前、空白分開），中間有別人存過也認得。
- 改日期（`op:'days'`）：只改「行程表」第 1 列，每天的內容留在原本的欄，所以整趟一起移動；天數從最後面加減，拿掉的那幾天還有內容就不動。自動刪除日照新的最後一天重算。離線的手機晚送來、那天已經拿掉的修改會被擋下。
- 日常用語「✨ 自動帶入」：`POST /api/phrase`（`worker/src/translate.js`），用 Workers AI 的 `gemma-4-26b-a4b-it` 把中文翻成當地語言、英文、拼音。兩種旅行都用這一個，Google 版的舊試算表不用更新；不用密碼；同一個 IP 每天 60 句、整個網站每天 1,000 句，在免費額度（每天 10,000 neurons）以內。6 秒沒回來就再問一次，最多等 20 秒。日文先請模型寫平假名再寫拼音，漢字才不會唸錯。換模型或提示詞時，要實際翻幾十句看過，`tools/test.js` 不會真的連 AI。
- 地理編碼：先問 `geocoder/Geocoder.gs`（Apps Script 的免費 Google 地圖服務，Worker secret `GOOGLE_GEO_URL`、`GOOGLE_GEO_KEY`）；查不到或額度用完才用 OpenStreetMap Nominatim（限定旅行的國家、地址逐步放寬，每秒 1 次）。結果存 D1 共用。
- 讀取副本：打開旅行、查地點從最近的 D1 副本讀（歐美比較快），修改和建立一律在主資料庫。回應附 bookmark，網頁下次帶 `?b=`，保證讀得到自己剛改的。要到 Cloudflare 後台 D1 → tripkit → Settings 開 Read Replication；沒開就全部走主資料庫，一樣能用。
- 自動刪除：每次存檔記下行程表最後一天（`end_date`，沒有日期就用最後修改日），每天台灣時間 03:00 的排程刪掉過了 30 天的旅行，也清掉半年沒用到的地點快取。網頁在旅程結束後會提醒下載備份。
- 防濫用：每個 IP 每天最多建 20 趟、全站每天 1000 趟；可以再開 Cloudflare Turnstile（`TURNSTILE_SITEKEY` + `TURNSTILE_SECRET`）。
- 金鑰只放 Worker secrets（`npx wrangler secret put …`），本機開發放 `worker/.dev.vars`（不進 git）。

第一次部署：

```sh
cd worker
npx wrangler login
npx wrangler d1 create tripkit            # 把印出來的 database_id 填進 wrangler.toml
npx wrangler d1 execute tripkit --remote --file schema.sql
npx wrangler d1 execute tripkit --remote --file migrations/0001_end_date.sql   # 舊資料庫才需要
npx wrangler d1 execute tripkit --remote --file migrations/0002_stats.sql      # 舊資料庫才需要
npx wrangler d1 execute tripkit --remote --file migrations/0003_last_batch.sql # 舊資料庫才需要
npx wrangler deploy                      # 把印出來的 https://tripkit-api.….workers.dev 填進 config.js 的 CF_API
```

登入的帳號看得到好幾個 Cloudflare 帳號時，用環境變數 `CLOUDFLARE_ACCOUNT_ID` 指定要部署到哪一個。不確定 Worker 在哪個帳號，就用 `npx wrangler deployments list --name tripkit-api` 查。

本機開發：`npx wrangler d1 execute tripkit --local --file schema.sql`，再 `npx wrangler dev`。自動帶入在本機也會連到線上的 Workers AI，會用掉免費額度。

## Google 試算表版

- 「建立旅行網頁」建好分頁後，同一個對話框會帶著使用者到 Apps Script 按一次「部署」，把 `/exec` 網址貼回來（部署預設值來自 `appsscript.json` 的 `webapp`）。
- 為什麼不自動部署：用 Apps Script API 從試算表裡部署，需要在程式的 Google Cloud 專案啟用 API。複製試算表時 Google 自動建立的預設專案，一般使用者沒辦法啟用（實測錯誤：`Apps Script API has not been used in project … or it is disabled`）。
- 整趟旅行的外觀預設和記帳貨幣存在試算表的「設定」分頁。
- 網頁上設定住幾晚、租車幾天、加交通和航班，用的是 `WebApi.gs` 的 `setStay`、`insert`（`kit` 4 以上）；舊的試算表不會出現這些按鈕。住宿或地址有改時，`travelFormulas_` 會在整批存完後更新範本那種「從上一站約多久」公式（沒填地址的住宿不當起點），自己改過起點的不動。
- 網頁上換編輯密碼用 `password_`（`kit` 7 以上，`action:'password'`，跟 Worker 一樣要舊密碼），改的是指令碼屬性 `EDIT_TOKEN`；試算表選單的「更改編輯密碼」不用舊密碼。
- 網頁上改日期、成員用 `daysOp_`、`memberOp_`（`kit` 6 以上），規則跟 `ops.js` 一樣。成員的修改紀錄存在指令碼屬性 `MEMBER_LOG`，讀取時放進 `記帳` 的 `mver`、`mlog`。改成員會真的插入或刪掉一欄，並更新第 2～4 列和分類小計的公式；欄位排法跟範本不同（成員從 C 欄連續排，接著分攤、TOTAL）就不動，請使用者在試算表改。
- 重送不重複：存檔的代號在 `CacheService` 記 6 小時。一批修改裡有一個丟出錯誤（例如試算表設了資料驗證），`doPost` 只回報那一個（「有一項沒存到：原因」，Worker 也一樣），其他照樣存；不能讓整批失敗，不然網頁重送時，前面存好的會多一筆。
- 網頁送來的字用 `write_` 寫：`setValue` 會把 `7-11`、`1/2`、`50%` 自動轉成日期或數字，所以 `asText_` 認出這些字，前面加 `'` 當文字存；一般數字和 `yyyy-mm-dd` 照舊交給試算表。
- 記帳、美食景點新增一筆和改分類時，網頁送的列號可能是舊的（別人剛在上面插了或刪了一列，這支手機還沒更新）。所以 `insert`、`moveRow` 照 `section`（分類名稱）重新找位置（`sectionRange_`，只在「記帳」分頁），找空位時連要寫的格子和 A 欄也要是空的（`guardCols_`，「物品」分頁不看 A 欄），有內容的格子和分類標題列都不會被當成空位。分類標題列：A 欄有名稱、B 欄空白、A 欄不是日期。標題被蓋掉時，在那一類第一筆上面插一列、A 欄打回名稱，再執行 `setupExpenseSplit`（或送 `{op:'sectionTotals', sheet:'記帳'}`）重新放小計。2027/1/1 以前複製的試算表要更新 WebApi.gs 才有。
- 以前複製的試算表要自己更新程式，步驟在網站的 `help.html#update-sheet`。

### 「行程表」分頁的格式

兩種版本一樣（`app.js` 的 `parsePlan` 靠 A 欄標籤找列）。第 1 列是日期，每天一欄。給使用者看的說明在 `help.html#sheet`。

| A 欄標籤 | 內容 |
| --- | --- |
| `區域` | 那天在哪裡（天氣、日出日落、地圖靠這個）；換地方寫「A -> B」 |
| `天上交通` | 這一列寫誰搭這班（可以空白），下面 4 列是航空公司／航班號碼、時間、機場、航廈；一班佔兩欄（出發、抵達）。同一天或前後兩天放不下時，再寫一次 `天上交通` 就是另一組，組數不限 |
| `路上交通` | 一格一段，到 `Price (NT$)` 那列為止；住宿之前可以再接第二段、第三段，各有自己的 `Price (NT$)`。橫向合併＝跨好幾天（租車） |
| `住宿` | 這一列是從上一站來的交通時間（Google 試算表版是 `=GOOGLEMAPS_DURATION()` 公式），下一列是住宿名稱；橫向合併＝住哪幾晚 |
| `酒店`、`地址`、`人數`、`Price (NT$)` | 住宿的簡稱、地址、人數、價格。訂房網址掛在住宿名稱那格的連結，Google 地圖連結掛在 `酒店` 那格（📍 用它） |
| `行程` | 這一列是當天主題，下面每一格是一個行程，可以加 Google 地圖連結；去過的前面有「✅ 」 |

標籤固定寫 `Price (NT$)`，金額用的是這趟旅行的記帳貨幣。

## 網站擁有者：第一次架設

1. **GitHub Pages**：repo 的 Settings → Pages → Source 選 **GitHub Actions**。push 到 `main` 就會部署。
2. **Cloudflare 版後端**：照上面「第一次部署」做，把 Worker 網址填進 `config.js` 的 `CF_API`。
3. **範本試算表**：
   1. 開一份新的 Google 試算表 → 擴充功能 → Apps Script。
   2. 把 `apps-script/` 的四個檔案貼進去：`WebApi.gs`、`Setup.gs`、`Travel.gs`、`appsscript.json`（建議，部署時的預設值會是對的）。要看到 `appsscript.json`，先到專案設定勾「在編輯器中顯示 appsscript.json」。之後的更新可以用 `node tools/deploy.js`，不用再手動貼。
   3. 確認 `Setup.gs` 的 `TK_SITE` 是網站網址。
   4. 函式選單選 `tkMakeTemplate` → 執行，會建好「👋 開始」說明頁。
   5. 試算表右上「共用」→ 知道連結的任何人可以**檢視**。
4. 把範本的「建立副本」連結填進 `config.js` 的 `TEMPLATE_COPY_URL`：`https://docs.google.com/spreadsheets/d/<範本 ID>/copy`
5. 首頁的「先看範例旅行」不想顯示的話，把 `config.js` 的 `DEMO` 改成 `false`。

## 更新程式碼

| 改了什麼 | 怎麼上線 |
| --- | --- |
| 網站（`app.js` 等） | push 到 `main` 就好，所有旅行馬上用新版。`?v=dev` 在部署時換成 commit SHA |
| `worker/` | 在 `worker/` 執行 `npx wrangler deploy` |
| `apps-script/` | `node tools/deploy.js` 推到範本試算表，之後新複製的試算表就是新版 |
| `worker/src/phrases.js` | 先跑 `node tools/sync_phrases.js` 同步到 `WebApi.gs`，再照上面部署 |
| `worker/src/packlist.js`、`template.js` 的 `PREP` | 先跑 `node tools/sync_packlist.js` 同步到 `WebApi.gs`，再照上面部署（只能用 Apps Script 也有的語法） |

部署、`git push` 是分開的兩件事，各自要做。

### Apps Script 要向下相容

已經複製出去的試算表不會自動更新，所以改 `WebApi.gs` 時：

- 網頁不能依賴新欄位才能運作。
- `doGet` 回傳的 `kit` 是 API 版本，網頁可以用它判斷舊試算表。

### `tools/`

- `node tools/test.js`：部署前的檢查。檢查所有 `.gs`、網站 `.js` 的語法，`worker/src` 模組載入得了，範本格式正確，`WebApi.gs` 的日常用語和行李清單跟 `worker/src` 一樣，自動帶入會整理模型的回答，Apps Script 裡沒有寫死金鑰。
- `node tools/deploy.js`：先跑 `test.js`，沒過就不部署。
  - 第一次要先做：到 <https://script.google.com/home/usersettings> 開啟「Google Apps Script API」，執行 `npx @google/clasp@2.4.2 login`（憑證存在家目錄的 `.clasprc.json`，不要 commit），再把 `deploy.example.json` 複製成 `deploy.json`（已在 `.gitignore`），填範本的 Script ID（Apps Script →「⚙️ 專案設定」→ ID）。
  - 線上的 `appsscript.json` 會保留；跟 repo 的不一樣時會提醒。
  - 線上有 repo 沒有的程式檔時會先停下來列出來（push 會刪掉它們），要留的加進 `deploy.json` 的 `"keep"`，可以刪的話加 `--force`。
  - 不會動到觸發條件、指令碼屬性和試算表內容。`.deploy/` 是它的工作目錄（不進 git）。
- `node tools/sync_phrases.js`、`node tools/sync_packlist.js`：把 `worker/src` 的資料寫進 `WebApi.gs` 標記起來的區塊，那段不要手改。
- `node tools/make_icons.js`：產生主圖示、四季分頁圖示和 PNG（PNG 需要 playwright）。
- `node tools/make_og.js`：重新產生連結預覽圖 `og.png`（需要 playwright）。
- `node tools/theme_art.js`：產生繪本風、素描風、手繪風、梵谷風頁首的雲、山丘、漩渦星空這些圖，寫進 `ehon.css`、`sketch.css`、`hand.css`、`gogh.css`。
- `python tools/pixel_sprites.py`：把像素風的咪幾、魚乾、天氣圖轉成 SVG 寫進 `pixel.css`。
- `node tools/stats.js [天數]`：看 Cloudflare 版的使用統計（每天新建、打開、存檔、記帳幾筆、旅行總數），預設最近 14 天；`--local` 看本機資料庫。

## 安全與隱私

- 知道網址的人能讀行程；寫入需要編輯密碼。不要寫護照號碼、訂位代號、信用卡資料。
- **Cloudflare 版**：資料存在網站擁有者的 Cloudflare D1。密碼只存雜湊。旅程最後一天過後 30 天自動刪除；之前可以在「更多」頁下載備份或刪除整趟旅行（分享到 createjotrip.com 的行程是另一份，刪除時可以選一起下架，自動刪除不會動它）。
- **Google 試算表版**：資料存在每個使用者自己的 Google 雲端硬碟，網頁應用程式以試算表擁有者身分執行，密碼存在指令碼屬性 `EDIT_TOKEN`。不會自動刪除；要停止分享：Apps Script → 部署 → 管理部署作業 → 封存。
- 錯誤紀錄：Worker 開了 Cloudflare Workers Logs（`wrangler.toml` 的 `observability`），每個被拒絕的請求記一行原因（不記密碼），Cloudflare 會連同請求網址保留幾天，用來查問題。
- 防亂用：同一個 IP 每分鐘最多 300 個請求（`wrangler.toml` 的 `ratelimits`）、密碼 10 分鐘最多錯 20 次、每天建立旅行、查地點、自動翻譯有上限；網頁只打開 http(s) 連結。
- **自動翻譯**：按「✨ 自動帶入」時，那一句中文會送到 Worker，用 Cloudflare Workers AI 翻譯（Google 試算表版也是）。Worker 不存、不記句子內容；畫面和使用說明都提醒不要填個人資料。
- 分享圖和列印版不放金額；分享圖不放旅行網址。
- **使用統計**：Worker 只在 D1 的 `stats` 表記每天的總數（新建、打開、存檔、記帳幾筆），不記 IP、不記是哪趟旅行。首頁、說明頁和範例旅行另外載入 Cloudflare Web Analytics（`config.js` 的 `CF_BEACON`，不用 cookie）看瀏覽人數；網址有旅行代號的頁面不載入，代號不會送出去。
- 金鑰（Turnstile secret、地點查詢金鑰）只放 Worker secrets 和 Apps Script 的指令碼屬性，不寫進程式碼；`tools/test.js` 會檢查。

## 贊助

JoTrip 免費、沒有廣告、不用註冊。覺得好用的話，歡迎 [☕ 請作者喝杯咖啡](https://portaly.cc/george16886/support)，贊助會用在網站維護和開發新功能。

網站每一頁最下方也有贊助按鈕，網址設定在 `config.js` 的 `SPONSOR_URL`。
