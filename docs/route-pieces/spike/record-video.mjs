// Renders ../media/request-flow.html to video: request-flow.mp4, and one clip
// for each of its requests. The page draws any moment on demand, so every frame
// is asked for by its time and nothing depends on how fast this machine is.
// Needs ffmpeg with libx264.
//   node record-video.mjs
//   node record-video.mjs /path/to/another.html    the videos land beside that page
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openChrome } from '../../partial-html-updates/spike/navigation/cdp.mjs';

const FPS = 30;
const SCALE = 1.5; // 1280 by 720 in the page, 1920 by 1080 in the video.
const page = resolve(
  process.argv[2] ?? fileURLToPath(new URL('../media/request-flow.html', import.meta.url)),
);
const name = basename(page, '.html');
const beside = (file) => join(dirname(page), file);

const chrome = await openChrome(Number(process.env.CHROME_PORT ?? 9366));
await chrome.send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 720,
  deviceScaleFactor: SCALE,
  mobile: false,
});
await chrome.goto(`file://${page}?record`, 800);
const duration = await chrome.evaluate('__duration');
const scenes = await chrome.evaluate('__scenes');
const frames = Math.ceil(duration * FPS);

const whole = beside(`${name}.mp4`);
const ffmpeg = spawn(
  'ffmpeg',
  [
    '-v',
    'error',
    '-y',
    '-f',
    'image2pipe',
    '-framerate',
    String(FPS),
    '-c:v',
    'png',
    '-i',
    '-',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-g',
    String(FPS / 2),
    '-movflags',
    '+faststart',
    whole,
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
);
for (let frame = 0; frame < frames; frame++) {
  await chrome.evaluate(`__seek(${frame / FPS})`);
  const { result } = await chrome.send('Page.captureScreenshot', { format: 'png' });
  if (!ffmpeg.stdin.write(Buffer.from(result.data, 'base64'))) {
    await once(ffmpeg.stdin, 'drain');
  }
}
ffmpeg.stdin.end();
await once(ffmpeg, 'close');
console.log(`${name}.mp4  ${duration.toFixed(1)} s, ${frames} frames`);
if (chrome.console.length > 0) {
  console.log(chrome.console.join('\n'));
}
chrome.close();

scenes.forEach(({ from, length }, index) => {
  const clip = beside(`${name}-${index + 1}.mp4`);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-ss',
    from.toFixed(3),
    '-t',
    length.toFixed(3),
    '-i',
    whole,
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-g',
    String(FPS / 2),
    '-movflags',
    '+faststart',
    clip,
  ]);
  console.log(`${name}-${index + 1}.mp4  ${length.toFixed(1)} s`);
});
