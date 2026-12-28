// Records the lab in headless Chrome and writes one GIF for each case to
// ../media. Needs `node gateway.mjs` running, and ffmpeg.
//
//   node record.mjs            every GIF
//   node record.mjs visitor    one of them
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChrome } from '../../partial-html-updates/spike/navigation/cdp.mjs';

const ORIGIN = process.env.ORIGIN ?? 'http://localhost:4610';
const media = new URL('../media/', import.meta.url).pathname;
const chrome = await openChrome(9363);
const { send, evaluate, sleep } = chrome;
const WIDTH = 1180;
const HEIGHT = 760;
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH,
  height: HEIGHT,
  deviceScaleFactor: 1,
  mobile: false,
});
// The panel with the page and its timeline.
const clip = { x: 300, y: 12, width: WIDTH - 312, height: 700, scale: 1 };

const inFrame = (expression) =>
  evaluate(
    `(() => { const view = document.getElementById('frame').contentWindow; const document_ = view.document; return (${expression})(view, document_); })()`,
  );
const click = (text) =>
  inFrame(
    `(view, doc) => { [...doc.querySelectorAll('a')].find((a) => a.textContent.trim() === ${JSON.stringify(text)}).click(); }`,
  );
const say = (caption, sub) =>
  evaluate(
    `document.getElementById('caption').textContent = ${JSON.stringify(caption)}; document.getElementById('sub').textContent = ${JSON.stringify(sub)};`,
  );
const quietly = async (name, ms) => {
  await evaluate(`run(${JSON.stringify(name)})`);
  await sleep(ms);
};

/** Each film is a list of steps: something to do, and how long to keep filming after it. */
const films = {
  'first-then-again': [
    [() => evaluate(`run('cold')`), 3200],
    [() => evaluate(`run('warm')`), 2600],
  ],
  'another-visitor': [
    [() => evaluate(`run('visitor')`), 3200],
    [() => evaluate(`run('order')`), 3200],
  ],
  'one-renderer-or-three': [
    [() => evaluate(`run('one')`), 3400],
    [() => evaluate(`run('spread')`), 2800],
  ],
  'slow-script': [[() => evaluate(`run('late')`), 5200]],
  'render-dies': [[() => evaluate(`run('dies')`), 3200]],
  'without-scripts': [[() => evaluate(`run('crawler')`), 3400]],
  click: [
    [
      () =>
        say(
          'A click: only the levels that change are asked for',
          'The page under the layout changes. The layout and the shell stay as they are.',
        ),
      900,
    ],
    [() => click('Order 8'), 2600],
    [() => click('Order 7'), 1800],
    [() => click('Profile'), 2400],
    [() => click('About'), 2200],
  ],
};
/** What has to have happened before a film starts, unfilmed. */
const before = {
  'another-visitor': () => quietly('cold', 2600),
  click: async () => {
    await quietly('cold', 2600);
    await evaluate(
      `document.getElementById('wait-1').value = 500; document.getElementById('wait-2').value = 900; document.getElementById('load').click()`,
    );
    await sleep(1500);
  },
};

async function film(name) {
  const frames = mkdtempSync(join(tmpdir(), 'pieces-film-'));
  await chrome.goto(`${ORIGIN}/_lab`, 700);
  await before[name]?.();
  const shots = [];
  const shoot = async () => {
    const { result } = await send('Page.captureScreenshot', { format: 'png', clip });
    const file = join(frames, `${String(shots.length).padStart(4, '0')}.png`);
    writeFileSync(file, Buffer.from(result.data, 'base64'));
    shots.push({ file, at: performance.now() });
  };
  for (const [act, ms] of films[name]) {
    await act();
    for (const until = performance.now() + ms; performance.now() < until;) {
      await shoot();
      await sleep(40);
    }
  }
  // Each frame for as long as it was on screen; the last one held, so the end can be read.
  const list = shots
    .map(({ file, at }, index) => {
      const next = shots[index + 1]?.at ?? at + 1800;
      return `file '${file}'\nduration ${((next - at) / 1000).toFixed(3)}`;
    })
    .join('\n');
  writeFileSync(join(frames, 'list.txt'), `${list}\nfile '${shots.at(-1).file}'\n`);
  const out = join(media, `${name}.gif`);
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    join(frames, 'list.txt'),
    '-vf',
    'fps=12,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    out,
  ]);
  rmSync(frames, { recursive: true, force: true });
  console.log(`${name}.gif  ${shots.length} frames`);
}

const wanted = process.argv.slice(2);
try {
  for (const name of wanted.length > 0 ? wanted : Object.keys(films)) {
    await film(name);
  }
} finally {
  chrome.close();
}
