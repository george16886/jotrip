# 宣傳素材

| 檔案 | 用途 |
| --- | --- |
| `threads.md` | Threads 串文（Cloudflare 版），6 則，每則 500 字以內 |
| `threads.mp4` | 串文第 1 則附的影片：直式 1080×1920、約 75 秒、沒有聲音 |
| `record/` | 重錄影片的腳本 |

這個資料夾不會部署到網站（`deploy.yml` 只複製網站要用的檔案）。

## 影片怎麼錄的

用 Playwright 開手機尺寸的瀏覽器，操作線上網站：

- 建立旅行的表單只填不送出，錄影時也擋掉了 `/api/trips`，不會真的建出旅行。
- 其他畫面都是範例旅行（`?demo`），只在瀏覽器裡跑，不會寫到任何資料。
- 為了拍到旅途中的「今天」卡片，瀏覽器時間調到旅行第 2 天；範例旅行的日期在真實天氣預報範圍外，天氣換成東京 12 月常見的氣溫。
- 範例旅行頂端的黃色提示框藏起來了；每段上方的黃色字幕是錄影時加上去的。

## 重錄

功能或畫面改了之後想重錄：

```sh
cd promo/record
npm init -y && npm i playwright
npx playwright install chromium ffmpeg
node record.js                       # 錄到 video/*.webm
ffmpeg -ss 1.7 -i video/<檔名>.webm -vf "fps=30,format=yuv420p" -c:v libx264 -crf 20 -movflags +faststart -an ../threads.mp4
```

開頭約 1.7 秒是空白頁（`record.js` 會印出 `INTRO_AT`），用 `-ss` 剪掉。字幕、順序、停留時間都在 `record.js` 裡改。
