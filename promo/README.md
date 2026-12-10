# 宣傳素材

| 檔案 | 用途 |
| --- | --- |
| `threads.md` | Threads 串文（J 人 P 人版，7 則），第 1 則附 `ad.mp4` |
| `features.md` | 特色表：七大特色（含記帳分帳）和使用限制，可以當宣傳文案或介紹頁的底稿 |
| `record/` | 操作教學片的錄影腳本（重錄才會產生 `threads.mp4`，沒有放在 repo）；`common.js` 廣告片也有用 |
| `ad.mp4` | 廣告片：直式 1080×1920、約 64 秒、輕爵士配樂、有配樂和音效（見下面「廣告片」） |
| `ad/` | 廣告片的拍攝、合成、配樂腳本 |

這個資料夾不會部署到網站（`deploy.yml` 只複製網站要用的檔案）。

## 影片怎麼錄的

用 Playwright 開手機版面的瀏覽器，操作線上網站：

- 建立旅行的表單只填不送出，錄影時也擋掉了 `/api/trips`，不會真的建出旅行。
- 其他畫面都是範例旅行（`?demo`），只在瀏覽器裡跑，不會寫到任何資料。
- 為了拍到旅途中的「今天」卡片，瀏覽器時間調到旅行第 2 天；範例旅行的日期在真實天氣預報範圍外，天氣換成東京 12 月常見的氣溫。
- 範例旅行頂端的黃色提示框藏起來了；每段上方的黃色字幕是錄影時加上去的。
- 背景音樂是 `record/music.py` 用程式合成的原創旋律（112 BPM、C–G–Am–F），沒有版權問題。

### 為什麼不用 Playwright 內建的錄影

- `recordVideo` 不會把畫面放大：手機畫面只會貼在影片左上角，其他地方填灰色。
- `deviceScaleFactor: 3` 也不行：擷取畫面只拿得到 360×640，放大後字會糊。

所以 `common.js` 把視窗開成 1080×1920，把網頁的 `<meta name="viewport">` 換成 `width=360, initial-scale=3`，網頁照手機版面排、放大 3 倍顯示，再向瀏覽器要每一幀的實際畫面。另外：

- 關掉 service worker：不然網站的離線快取會直接回應頁面，改不到 `<meta viewport>`。
- 關掉橫向滑動返回：不然左右滑卡片會被當成「上一頁」。

## 重錄

功能或畫面改了之後想重錄：

```sh
cd promo/record
npm init -y && npm i playwright
npx playwright install chromium
node record.js     # 存每一幀到 frames/
node build.js      # 合成音樂、組成 ../threads.mp4（需要 ffmpeg 和 python + numpy）
```

- ffmpeg 不在 PATH 裡的話，用環境變數 `FFMPEG` 指定路徑。
- 字幕、順序、停留時間都在 `record.js` 裡改；音樂在 `music.py` 改。

## 廣告片（ad.mp4）

跟 `record/` 錄的教學片（一路操作下去）不同，廣告片是剪過的：

| 秒 | 段落 |
| --- | --- |
| 0–5.3 | 群組裡大家一直問 J 人（幾點集合、地址、要給誰錢…）→「每趟旅行，／都有一個 J 人在忙」 |
| 5.3–9.3 | 配樂進來，圖示、JoTrip 和「J 人揪，全團一起 Trip。」 |
| 9.3–47.3 | 功能快剪（11 段，含大卡片拖曳換順序）：手機框裡放實際操作畫面，上面大標題；每段換一個底色，剪接點對在節拍上 |
| 47.3–52.7 | 三種外觀三支手機並排 |
| 52.7–56 | 分享圖 |
| 56–58.7 | 免費・沒有廣告・不用下載・不用註冊，一行一行出現 |
| 58.7–64 | 結尾：網址和「先看範例旅行」 |

```sh
cd promo/ad
LOCAL_SITE=../.. node shoot.js   # 一個功能錄一個鏡頭到 shots/（也可以只錄幾個：node shoot.js money pack）
node render.js --still 5 12.3   # 先看這幾秒的畫面（stills/）
node render.js           # 合成配樂、一幀一幀畫出來，輸出 ../ad.mp4（約 2～3 分鐘）
```

- `timeline.json`：節拍（`bpm`，目前 90）、每一段的時間、用哪個鏡頭、從鏡頭第幾秒開始、播放速度、底色和標題文字。改這裡就好，畫面和配樂都會跟著對齊。
- `compose.html`：畫面。所有動畫都是時間的函數（`renderAt(秒)`），同一個時間點永遠畫出一樣的畫面，所以不會掉幀。
- `music.py`：程式合成的原創配樂和音效（輕爵士：搖擺節奏、walking bass、電鋼琴、鐵琴），節拍和時間都讀 `timeline.json`，會自動對齊。
- 拍攝沿用 `record/common.js`（要先在 `record/` 裝好 Playwright）；同樣只操作範例旅行和不送出的建立表單。
- `LOCAL_SITE=<資料夾>`：網站的檔案改從本機讀，還沒部署的改動也錄得到（不設就錄線上網站）。匯率、地點這些服務照樣連線上。
- 字型用 Windows 內建的 Noto Sans TC；ffmpeg 一樣用環境變數 `FFMPEG` 指定。
