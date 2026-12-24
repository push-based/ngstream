import { expect, test } from './demo';

test('the inspector cuts a streamed response into the flushes the server wrote', async ({
  page,
}) => {
  await page.goto('/inspect');
  const flushes = page.locator('.flushes > li');
  // The last flush is the end of the document, two seconds after the first.
  await expect(flushes.last()).toContainText('DOMContentLoaded', { timeout: 10_000 });

  const kinds = await flushes.locator('.box-head .tag').allTextContents();
  expect(kinds.map((kind) => kind.trim())).toEqual([
    'shell',
    'chunk',
    'chunk',
    'chunk',
    'chunk',
    'tail',
  ]);
  await expect(flushes.first()).toContainText('Still in flight on the server: 4');
  await expect(flushes.first()).toContainText('The "outside any block" quote, as sent: “”');
  await expect(flushes.nth(4)).toContainText('Marked done');
  for (const earlier of [1, 2, 3]) {
    await expect(flushes.nth(earlier)).not.toContainText('Marked done');
  }
});

test('an address with no page is answered 404, with the not-found page', async ({ request }) => {
  // Not in a browser: Chrome reports a 404 document in the console, as an error.
  const response = await request.get('/no-such-page');

  expect(response.status()).toBe(404);
  expect(await response.text()).toContain('This page does not exist');
});
