# 宣傳素材

| 檔案 | 用途 |
| --- | --- |
| `features.md` | 特色表：七大特色（含記帳分帳）和使用限制，可以當宣傳文案或介紹頁的底稿 |
| `threads.md` | Threads 串文（Cloudflare 版），6 則，每則 500 字以內 |
| `threads.mp4` | 串文第 1 則附的影片：直式 1080×1920、約 78 秒、有背景音樂 |
| `record/` | 重錄影片的腳本 |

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
