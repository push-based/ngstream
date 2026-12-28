// Films of the docs figures on the "Route pieces" page, for a place that cannot
// run them: ../media/figure-*.gif. Needs ffmpeg and the built docs served:
//   pnpm nx build docs && (cd apps/docs && pnpm exec vp preview --port 4733 --strictPort)
//   node record-figures.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openChrome } from '../../partial-html-updates/spike/navigation/cdp.mjs';
const tmp = mkdtempSync(join(tmpdir(), 'route-pieces-figures-'));
const out = fileURLToPath(new URL('../media', import.meta.url));
const ORIGIN = process.env.DOCS ?? 'http://localhost:4733';
const chrome = await openChrome(9364);
await chrome.send('Emulation.setDeviceMetricsOverride', {
  width: 1180,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: false,
});
await chrome.goto(`${ORIGIN}/docs/caching/route-pieces`, 500);
for (let i = 0; i < 60; i++) {
  if (
    await chrome.evaluate(
      `document.readyState === 'complete' && !!document.querySelector('docs-piece-store')`,
    )
  )
    break;
  await chrome.sleep(100);
}
await chrome.sleep(600);
await chrome.evaluate(
  `for (const h of document.querySelectorAll('header')) if (['sticky', 'fixed'].includes(getComputedStyle(h).position)) h.style.visibility = 'hidden'`,
);
const boxes = {};
async function frame(selector, file) {
  // One box per figure, taken at its first frame, so every frame of a film has one size.
  boxes[selector] ??= await chrome.evaluate(
    `(() => { const e = document.querySelector(${JSON.stringify(selector)}); scrollTo(0, e.getBoundingClientRect().top + scrollY - 40); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), width: Math.round(r.width / 2) * 2, height: Math.round(r.height / 2) * 2 }; })()`,
  );
  await chrome.sleep(120);
  const { result } = await chrome.send('Page.captureScreenshot', {
    format: 'png',
    clip: { ...boxes[selector], scale: 1 },
    captureBeyondViewport: true,
  });
  writeFileSync(file, Buffer.from(result.data, 'base64'));
}
function gif(name, frames) {
  const list =
    frames.map(([file, ms]) => `file '${file}'\nduration ${(ms / 1000).toFixed(3)}`).join('\n') +
    `\nfile '${frames.at(-1)[0]}'\n`;
  writeFileSync(`${tmp}/${name}.txt`, list);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    `${tmp}/${name}.txt`,
    '-vf',
    'fps=10,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    `${out}/${name}.gif`,
  ]);
  console.log(name, frames.length, 'frames');
}
const next = (selector) =>
  chrome.evaluate(
    `[...document.querySelectorAll(${JSON.stringify(selector)} + ' .arrows button')].at(-1).click()`,
  );

let frames = [];
for (let step = 1; step <= 5; step++) {
  const f = `${tmp}/store-${step}.png`;
  await frame('docs-piece-store', f);
  frames.push([f, step === 5 ? 4500 : 3200]);
  if (step < 5) await next('docs-piece-store');
}
gif('figure-store', frames);

frames = [];
for (let t = 0; t <= 1400; t += 50) {
  await chrome.evaluate(
    `(() => { const i = document.querySelector('docs-piece-renderers input'); i.value = ${t}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  );
  const f = `${tmp}/renderers-${t}.png`;
  await frame('docs-piece-renderers', f);
  frames.push([f, t === 0 ? 900 : t === 1400 ? 2500 : 200]);
}
gif('figure-renderers', frames);

frames = [];
for (let step = 1; step <= 4; step++) {
  const f = `${tmp}/arrival-${step}.png`;
  await frame('docs-piece-arrival', f);
  frames.push([f, step === 4 ? 5000 : 4000]);
  if (step < 4) await next('docs-piece-arrival');
}
gif('figure-arrival', frames);
await frame('docs-piece-click', `${out}/figure-click.png`);
chrome.close();
