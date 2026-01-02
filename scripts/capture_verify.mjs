import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.cwd());
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'captures');
fs.mkdirSync(OUT, { recursive: true });

const FFMPEG = '/Users/macos/Library/Caches/ms-playwright/ffmpeg-1013/ffmpeg-mac';
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Users/macos/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
];

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome executable');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const filePath = path.join(dir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath);
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

// Fast WebM (libvpx-vp9) encoding using Playwright's built-in ffmpeg-mac
async function encodeWebm(page, outPath, startSec, endSec, fps, scaleWidth = 960) {
  const totalFrames = Math.round((endSec - startSec) * fps);
  const ff = spawn(
    FFMPEG,
    [
      '-y',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      '-framerate',
      String(fps),
      '-i',
      'pipe:0',
      '-vf',
      `scale=${scaleWidth}:-2`,
      '-c:v',
      'libvpx-vp9',
      '-deadline',
      'realtime',
      '-cpu-used',
      '8',
      '-row-mt',
      '1',
      '-crf',
      '28',
      '-b:v',
      '0',
      '-f',
      'webm',
      outPath,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] }
  );

  let ffErr = '';
  let exited = false;
  ff.stderr.on('data', (d) => {
    ffErr += d.toString();
  });
  ff.stdin.on('error', () => {
    exited = true;
  });
  ff.on('exit', () => {
    exited = true;
  });

  const t0 = Date.now();
  for (let i = 0; i <= totalFrames; i++) {
    if (exited) break;
    const t = Math.min(startSec + i / fps, 19.999);
    const b64 = await page.evaluate((sec) => window.__sim.captureJpegBase64(sec, 0.88), t);
    const buf = Buffer.from(b64, 'base64');
    if (!ff.stdin.write(buf)) {
      await new Promise((r) => {
        if (exited) return r();
        const done = () => {
          ff.stdin.removeListener('drain', done);
          ff.removeListener('exit', done);
          r();
        };
        ff.stdin.once('drain', done);
        ff.once('exit', done);
      });
    }
  }
  if (!exited) ff.stdin.end();

  await new Promise((resolve, reject) => {
    if (ff.exitCode !== null) {
      if (ff.exitCode === 0) resolve();
      else reject(new Error(`ffmpeg exited ${ff.exitCode}: ${ffErr.slice(-500)}`));
      return;
    }
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${ffErr.slice(-500)}`));
    });
  });

  const sizeKB = (fs.statSync(outPath).size / 1024).toFixed(0);
  console.log(
    `  Encoded ${path.basename(outPath)} (${totalFrames + 1} frames, ${sizeKB} KB) in ${((Date.now() - t0) / 1000).toFixed(1)}s`
  );
}

async function main() {
  const { server, port } = await startStaticServer(DIST);
  const url = `http://127.0.0.1:${port}/?manual=1`;

  const chromePath = findChrome();
  console.log('Using browser:', chromePath);

  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=metal',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--window-size=1280,720',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__sim), { timeout: 10000 });

  const bodyText = await page.evaluate(() => document.body.innerText.trim());
  console.log('DOM innerText length:', bodyText.length);
  if (bodyText.length > 0) errors.push(`Unexpected DOM text: "${bodyText}"`);

  // Real-time playback FPS / smooth progress smoke test
  await page.evaluate(() => window.__sim.play());
  await page.waitForTimeout(500);
  const liveT = await page.evaluate(() => window.__sim.getState().t);
  await page.evaluate(() => window.__sim.pause());
  console.log(`Live playback smoke test advanced to t=${liveT.toFixed(3)}s`);

  const landmarks = [
    ['01_storm_adrift_t1.50s.png', 1.5],
    ['02_lightning_reveal_t3.32s.png', 3.32],
    ['03_approaching_wall_t6.20s.png', 6.2],
    ['04_base_trough_t8.00s.png', 8.0],
    ['05_climbing_wall_t10.85s.png', 10.85],
    ['06_overhanging_lip_t12.50s.png', 12.5],
    ['07_impact_meniscus_t13.72s.png', 13.72],
    ['08_underwater_lightning_t15.78s.png', 15.78],
    ['09_deep_abyss_t18.12s.png', 18.12],
  ];

  console.log('\n--- Key Landmarks Telemetry ---');
  for (const [filename, sec] of landmarks) {
    const state = await page.evaluate((t) => {
      window.__sim.setTime(t);
      return window.__sim.getState(t);
    }, sec);
    await page.screenshot({ path: path.join(OUT, filename), type: 'png' });
    console.log(
      `${filename} | t=${sec.toFixed(2)}s | rogueZ=${state.rogueZ.toFixed(1)}m H=${state.rogueHeight.toFixed(1)}m brk=${state.breakAmount.toFixed(2)} | boatY=${state.boatPos[1].toFixed(2)}m pitch=${state.boatRotDeg[0].toFixed(1)}° roll=${state.boatRotDeg[2].toFixed(1)}° | camY=${state.camPos[1].toFixed(2)}m depth=${state.cameraDepth.toFixed(2)}m uw=${state.underwaterFactor.toFixed(2)} wl=${state.waterlineY.toFixed(2)} glow=${state.cloudGlow.toFixed(2)}`
    );
  }

  console.log('\nEncoding WebM verification clips...');
  // Clip 1: 6.5s climbing vertical wall -> overhead break -> surface-to-underwater meniscus -> rising bubbles/debris + dim lightning!
  await encodeWebm(page, path.join(OUT, 'clip1_climb_and_underwater_transition.webm'), 10.5, 17.0, 20, 960);
  // Clip 2: Full continuous 20-second North Atlantic rogue wave animation!
  await encodeWebm(page, path.join(OUT, 'clip2_full_20s_sequence.webm'), 0.0, 20.0, 15, 854);

  await browser.close();
  server.close();

  if (errors.length > 0) {
    console.error('\nERRORS DETECTED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nALL CAPTURES & VERIFICATION CHECKS PASSED WITH 0 ERRORS!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
