import { box, events, expect, positions, test } from './demo';

/**
 * `/walkthrough`: four blocks whose data takes 500 ms (A), 800 ms (D), 1200 ms
 * (B) and 2000 ms (C, nested in B), and the event log of what happened to each.
 */

const BLOCKS = ['Block A', 'Block B', 'Block C', 'Block D'] as const;

test('each block arrives when its data does, and hydrates as its trigger says', async ({
  page,
}) => {
  await page.goto('/walkthrough');
  for (const name of BLOCKS) {
    await expect(box(page, name).locator('.status--hydrated').last()).toBeVisible();
  }

  // Rendered on the server, each from its own response; the browser asked for nothing.
  for (const name of BLOCKS) {
    await expect(box(page, name).locator('.data').last()).toContainText('answered by the server');
  }
  await expect(page.getByRole('heading', { name: /Requests the browser sent/ })).toHaveText(
    '6 · Requests the browser sent: 0',
  );
  // Outside any block: not in the server's HTML, so the browser rendered it.
  await expect(page.locator('.quote')).toHaveText('“Data A arrived after 500 ms.”');

  const at = positions(await events(page), [
    'Shell parsed',
    '"Block A"',
    'Block A hydrated.',
    '"Block D"',
    '"Block B"',
    'Block B hydrated.',
    '"Block C"',
    'Block C hydrated.',
    'Marked done',
    'Block D hydrated.',
  ]);
  // The chunks, in the order the data arrived: A, D, B, then C by itself.
  expect(at['Shell parsed']).toBeLessThan(at['"Block A"']);
  expect(at['"Block A"']).toBeLessThan(at['"Block D"']);
  expect(at['"Block D"']).toBeLessThan(at['"Block B"']);
  expect(at['"Block B"']).toBeLessThan(at['"Block C"']);
  // `hydrate when`: as soon as the block's own data is there, with others still out.
  expect(at['"Block A"']).toBeLessThan(at['Block A hydrated.']);
  expect(at['Block A hydrated.']).toBeLessThan(at['"Block B"']);
  expect(at['Block B hydrated.']).toBeLessThan(at['"Block C"']);
  expect(at['"Block C"']).toBeLessThan(at['Block C hydrated.']);
  // `hydrate on idle`: held until the stream is done, though its chunk came second.
  expect(at['Marked done']).toBeLessThan(at['Block D hydrated.']);

  // Hydrated means live.
  const button = box(page, 'Block A').getByRole('button');
  await button.click();
  await expect(button).toHaveText('Clicked 1 time');
});

for (const [scale, what] of [
  ['0.05', 'data that races Angular’s start'],
  ['0', 'data that is all in the shell'],
] as const) {
  test(`with ${what}, the browser still asks for nothing`, async ({ page }) => {
    await page.goto(`/walkthrough?scale=${scale}`);
    for (const name of BLOCKS) {
      await expect(box(page, name).locator('.status--hydrated').last()).toBeVisible();
      await expect(box(page, name).locator('.data').last()).toContainText('answered by the server');
    }
    await expect(page.getByRole('heading', { name: /Requests the browser sent/ })).toHaveText(
      '6 · Requests the browser sent: 0',
    );
    positions(await events(page), ['Shell parsed', 'Marked done', 'Block D hydrated.']);
  });
}
