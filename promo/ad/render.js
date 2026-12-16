// 把 compose.html 一幀一幀畫出來，配上 music.py 的配樂，輸出 ../ad.mp4。
//   node render.js                 整支
//   node render.js --still 5 12.3  只輸出這幾秒的截圖到 stills/（檢查畫面用）
//   node render.js --tl timeline-update.json --out update.mp4  另一支影片（也可以接 --still，要放最後）
// 需要先 node shoot.js 錄好素材；ffmpeg 用環境變數 FFMPEG 指定（預設 PATH 裡的 ffmpeg），python 要有 numpy。
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('../record/common');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args.splice(i, 2)[1]; };
const TL_FILE = path.join(__dirname, opt('--tl', 'timeline.json'));
const OUT_FILE = path.join(__dirname, '..', opt('--out', 'ad.mp4'));
const TL = JSON.parse(fs.readFileSync(TL_FILE, 'utf8'));
const stills = args[0] === '--still' ? args.slice(1).map(Number) : null;

// 每個鏡頭：幀的檔名和從開始算的秒數
const SHOTS = {};
for (const name of fs.readdirSync(path.join(__dirname, 'shots'))) {
  const { end, frames } = JSON.parse(fs.readFileSync(path.join(__dirname, 'shots', name, 'frames.json'), 'utf8'));
  const t0 = frames[0].t;
  SHOTS[name] = { dur: end - t0, frames: frames.map((f) => ({ name: f.name, t: f.t - t0 })) };
}

(async () => {
  const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await page.addInitScript(([tl, shots]) => { window.TL = tl; window.SHOTS = shots; }, [TL, SHOTS]);
  await page.goto('file:///' + path.join(__dirname, 'compose.html').replace(/\\/g, '/'));
  await page.evaluate(() => document.fonts.ready);
  const cdp = await page.context().newCDPSession(page);
  const grab = async (t, format = 'jpeg') => {
    await page.evaluate((t) => window.renderAt(t), t);
    const { data } = await cdp.send('Page.captureScreenshot', { format, quality: format === 'jpeg' ? 95 : undefined });
    return Buffer.from(data, 'base64');
  };

  if (stills) {
    const dir = path.join(__dirname, 'stills');
    fs.mkdirSync(dir, { recursive: true });
    for (const t of stills) fs.writeFileSync(path.join(dir, `t${t.toFixed(2)}.jpg`), await grab(t));
    console.log(`已輸出 ${stills.length} 張到 ${dir}`);
    return b.close();
  }

  const music = path.join(__dirname, 'music.wav');
  execFileSync(process.env.PYTHON || 'python', [path.join(__dirname, 'music.py'), TL_FILE, music], { stdio: 'inherit' });

  const out = OUT_FILE;
  const ff = spawn(process.env.FFMPEG || 'ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(TL.fps), '-c:v', 'mjpeg', '-i', '-',
    '-i', music,
    '-vf', 'scale=1080:1920:in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-c:a', 'aac', '-b:a', '192k',
    '-shortest', '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, no) => ff.on('close', (c) => (c ? no(new Error('ffmpeg ' + c)) : ok())));

  const n = Math.round(TL.duration * TL.fps);
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const buf = await grab(i / TL.fps);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 60 === 0) process.stdout.write(`\r${i}/${n} 幀（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  }
  ff.stdin.end();
  await done;
  await b.close();
  console.log(`\n已輸出 ${out}（${TL.duration} 秒）`);
})().catch((e) => { console.error(e); process.exit(1); });
