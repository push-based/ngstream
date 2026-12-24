import type { Locator, Page } from '@playwright/test';
import { box, expect, test } from './demo';

/**
 * `/`: one widget whose data takes five seconds. The shell goes out at once
 * with a placeholder, the widget follows in the same response, and the page
 * holds its hydration back for two more seconds so each step can be seen.
 */

/** One of the three timed steps at the top of the page. */
const step = (page: Page, name: string): Locator =>
  page.locator('.step', { hasText: name }).locator('.step-time');

/** A step's time in milliseconds, once it has one. */
async function time(page: Page, name: string): Promise<number> {
  const text = await step(page, name).innerText();
  expect(text, name).toMatch(/^\d+ ms$/);
  return Number.parseInt(text, 10);
}

test('the response sends the shell at once and the widget when its data is there', async ({
  baseURL,
}) => {
  const started = performance.now();
  const response = await fetch(new URL('/', baseURL));
  expect(response.headers.get('content-type')).toContain('text/html');

  let html = '';
  let shellAt: number | undefined;
  let widgetAt: number | undefined;
  for await (const piece of response.body!.pipeThrough(new TextDecoderStream())) {
    html += piece;
    const now = performance.now() - started;
    if (html.includes('Placeholder.</strong>')) {
      shellAt ??= now;
    }
    if (html.includes('<template data-ngs')) {
      widgetAt ??= now;
    }
  }

  expect(shellAt, 'the shell, with the placeholder').toBeDefined();
  expect(widgetAt, 'the chunk with the widget').toBeDefined();
  // Five seconds apart on the server. Anything close to nothing was buffered.
  expect(widgetAt! - shellAt!).toBeGreaterThan(4000);

  const [shell, chunk] = html.split('<template data-ngs');
  expect(shell).not.toContain('<demo-widget');
  expect(shell).not.toContain('</body>');
  expect(chunk).toContain('<demo-widget');
  expect(chunk).toContain('__ngs.push(');
  expect(html.trimEnd()).toMatch(/<\/body>\s*<\/html>$/);
});

test('the page shows the placeholder, then the widget, then hydrates it', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' });
  const slot = box(page, 'Widget');

  await expect(slot.getByText('Placeholder.')).toBeVisible();
  await expect(step(page, 'Shell arrives')).toHaveText(/^\d+ ms$/);
  await expect(step(page, 'Widget HTML arrives')).toHaveText('waiting');

  // The widget's markup, from the server: plain HTML for the two seconds this page waits.
  await expect(slot.locator('.widget-state')).toHaveText('Server HTML · not hydrated yet', {
    timeout: 10_000,
  });
  await expect(slot.getByText('Placeholder.')).toBeHidden();
  await expect(slot.locator('.widget-state')).toHaveText('Hydrated', { timeout: 10_000 });

  const shellAt = await time(page, 'Shell arrives');
  const widgetAt = await time(page, 'Widget HTML arrives');
  const hydratedAt = await time(page, 'Widget hydrates');
  expect(widgetAt - shellAt).toBeGreaterThan(4000);
  expect(hydratedAt - widgetAt).toBeGreaterThan(1900);

  await slot.getByRole('button', { name: 'Add one' }).click();
  await expect(slot.locator('.widget-value')).toHaveText('1');
});

test('a click on the widget before it is hydrated hydrates it and runs the click', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'commit' });
  const slot = box(page, 'Widget');
  await expect(slot.locator('.widget-state')).toHaveText('Server HTML · not hydrated yet', {
    timeout: 10_000,
  });

  await slot.getByRole('button', { name: 'Add one' }).click();

  await expect(slot.locator('.widget-value')).toHaveText('1');
  await expect(slot.locator('.widget-state')).toHaveText('Hydrated');
  // At the click, not at the end of the pause.
  const waited = (await time(page, 'Widget hydrates')) - (await time(page, 'Widget HTML arrives'));
  expect(waited).toBeLessThan(1900);
});
