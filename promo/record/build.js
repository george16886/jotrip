// 把 record.js 存的 frames/ 組成 ../threads.mp4，配上 music.py 合成的音樂：node build.js
// 需要 ffmpeg（環境變數 FFMPEG 指定路徑，預設用 PATH 裡的 ffmpeg）和 python（numpy）。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = path.join(__dirname, 'frames');
const { end, frames } = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'));
if (!frames.length) throw new Error('frames/ 是空的，先跑 node record.js');

// 瀏覽器只在畫面有變的時候給新的一幀：每幀停留到下一幀出現為止
const lines = [];
frames.forEach((f, i) => {
  const next = i + 1 < frames.length ? frames[i + 1].t : end;
  lines.push(`file '${f.name}'`, `duration ${Math.max(0.001, next - f.t).toFixed(4)}`);
});
lines.push(`file '${frames.at(-1).name}'`); // concat 的最後一幀要再寫一次，duration 才會生效
fs.writeFileSync(path.join(dir, 'list.txt'), lines.join('\n'));
const total = end - frames[0].t;

const music = path.join(dir, 'music.wav');
execFileSync(process.env.PYTHON || 'python', [path.join(__dirname, 'music.py'), total.toFixed(2), music], { stdio: 'inherit' });

const out = path.join(__dirname, '..', 'threads.mp4');
execFileSync(process.env.FFMPEG || 'ffmpeg', [
  '-y', '-loglevel', 'error',
  '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
  '-i', music,
  // 截圖是 JPEG 全範圍顏色，轉成影片用的標準範圍（不然有些手機播放會偏色）
  '-vf', 'scale=1080:1920:flags=lanczos:in_range=pc:out_range=tv,fps=30,format=yuv420p', '-color_range', 'tv',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20',
  '-c:a', 'aac', '-b:a', '160k',
  '-shortest', '-movflags', '+faststart', out,
], { stdio: 'inherit' });
console.log(`已輸出 ${out}（${total.toFixed(1)} 秒）`);
