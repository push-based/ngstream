import type { Locator } from '@playwright/test';
import { box, events, expect, positions, test } from './demo';

/**
 * `/replay`: three parts with a button each, one in the shell and two streamed
 * (the reviews after one second, the recommendations after three). A streamed
 * part stays server HTML for three seconds after it lands, unless it is clicked.
 */

const state = (part: Locator): Locator => part.locator('.counter-state');
const count = (part: Locator): Locator => part.locator('.counter-value');
const NOT_HYDRATED = 'Server HTML · not hydrated yet';

test('a click on a streamed part before it is hydrated hydrates it and runs the click', async ({
  page,
}) => {
  await page.goto('/replay', { waitUntil: 'commit' });
  const reviews = box(page, 'Reviews');
  await expect(state(reviews)).toHaveText(NOT_HYDRATED, { timeout: 10_000 });

  await reviews.getByRole('button', { name: 'Mark as helpful' }).click();

  await expect(count(reviews)).toHaveText('1');
  await expect(state(reviews)).toHaveText('Hydrated');
  const at = positions(await events(page), [
    'Reviews: clicked before Angular hydrated it.',
    'Reviews hydrated.',
    'Reviews: Angular ran the click. The count is 1.',
  ]);
  expect(at['Reviews: clicked before Angular hydrated it.']).toBeLessThan(at['Reviews hydrated.']);

  // The other streamed part is left alone: it lands later and waits out its pause.
  const recommendations = box(page, 'Recommendations');
  await expect(state(recommendations)).toHaveText(NOT_HYDRATED, { timeout: 10_000 });
  await expect(state(recommendations)).toHaveText('Hydrated', { timeout: 10_000 });
  await expect(count(recommendations)).toHaveText('0');
});

test('clicks from before Angular starts run when it does', async ({ page }) => {
  // Angular starts two seconds late: the shell and the reviews are both plain HTML until then.
  await page.goto('/replay?boot=2000', { waitUntil: 'commit' });
  const product = box(page, 'Product');
  const reviews = box(page, 'Reviews');

  await expect(state(product)).toHaveText(NOT_HYDRATED);
  await product.getByRole('button', { name: 'Add to cart' }).click();
  await expect(state(reviews)).toHaveText(NOT_HYDRATED, { timeout: 10_000 });
  await reviews.getByRole('button', { name: 'Mark as helpful' }).click();
  await expect(count(product)).toHaveText('0');

  await expect(count(product)).toHaveText('1', { timeout: 10_000 });
  await expect(state(product)).toHaveText('Hydrated');
  await expect(count(reviews)).toHaveText('1');
  await expect(state(reviews)).toHaveText('Hydrated');
});
