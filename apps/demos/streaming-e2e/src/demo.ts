import { type Locator, type Page, expect, test as base } from '@playwright/test';

/**
 * `test`, with a page that fails its test when the console has an error or a
 * warning: a hydration mismatch ends up there, with the page looking right.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
    // The demo's fonts are the one thing it asks another host for.
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({ contentType: 'text/css', body: '' }),
    );

    await use(page);

    expect(problems, 'errors and warnings in the console').toEqual([]);
  },
});

export { expect };

/** One labelled part of a page: every box in the demo names itself. */
export const box = (page: Page, name: string): Locator => page.locator(`[data-box="${name}"]`);

/** What the event log says happened, in order. */
export async function events(page: Page): Promise<string[]> {
  return page
    .getByRole('complementary', { name: 'Event log' })
    .getByRole('listitem')
    .locator('.text')
    .allTextContents();
}

/**
 * Where in the log each of `parts` first appears, having checked that every one
 * is there: the order of two things is the order of their positions.
 */
export function positions<const T extends string>(log: string[], parts: T[]): Record<T, number> {
  const found = {} as Record<T, number>;
  for (const part of parts) {
    found[part] = log.findIndex((text) => text.includes(part));
    expect(found[part], `"${part}" in the event log:\n${log.join('\n')}`).toBeGreaterThanOrEqual(0);
  }
  return found;
}
