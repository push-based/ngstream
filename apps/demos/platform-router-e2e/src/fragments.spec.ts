import {
  answers,
  expect,
  fragmentAt,
  isLastPart,
  log,
  main,
  menu,
  open,
  paths,
  test,
  title,
  watchFragments,
  withoutFetchingAhead,
} from './demo';

const FROM_SERVER = 'data from the server';
const FROM_BROWSER = 'data from the browser';

// What a click does by itself. The demo's links also fetch their pages ahead
// of it: `speculation.spec.ts`.
test.beforeEach(({ page }) => withoutFetchingAhead(page));

test.describe('a page load', () => {
  test('is a streamed document that Angular hydrates', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/trail/2');

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await expect(log(page).first().locator('.tag')).toHaveText('document');
    await expect(log(page).first()).toContainText('API requests from the browser: 0');
    expect(paths(fragments)).toEqual([]);

    // A listener: server markup alone does nothing.
    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
    await expect(main(page).getByText('1 saved in this visit')).toBeVisible();
  });
});

test.describe('a navigation inside the app', () => {
  test('a page with data comes as a fragment in parts', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await main(page).getByRole('link', { name: 'Three Tarns' }).click();

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(
      main(page).getByRole('region', { name: 'Trail reports' }).getByRole('listitem'),
    ).toHaveCount(3);
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);

    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('fragment');
    await expect(entry).toContainText('before its data was in');
    await expect(entry).toContainText('API requests from the browser: 0');

    // The component, then the trail, then its reports: each block with the
    // response it was rendered from. The response is read to its end.
    const fragment = await fragmentAt(fragments, '/_fragment/trail/2');
    expect(fragment.type).toContain('application/x-ndjson');
    expect(fragment.lines).toHaveLength(3);
    expect(String(fragment.lines[0]?.['markup'])).toContain('<demo-trail');
    expect(isLastPart(fragment.lines[1])).toBe(false);
    expect(isLastPart(fragment.lines[2])).toBe(true);

    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });

  test('a page without data comes as a whole fragment', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await menu(page, 'How it works').click();

    await expect(title(page)).toHaveText('How a navigation works');
    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('fragment');
    await expect(entry).toContainText("rendered this page's component alone");

    const fragment = await fragmentAt(fragments, '/_fragment/how');
    expect(fragment.type).toContain('application/json');
    expect(fragment.lines).toHaveLength(1);
    expect(String(fragment.lines[0]?.['markup'])).toContain('<demo-how');
  });

  test("the page's elements are the ones the server sent", async ({ page }) => {
    // Every part of a fragment goes into the page through a <template>. An
    // element the browser rendered itself never was in one.
    await page.addInitScript(() => {
      const html = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      Object.defineProperty(HTMLTemplateElement.prototype, 'innerHTML', {
        configurable: true,
        get(this: HTMLTemplateElement): unknown {
          return html?.get?.call(this);
        },
        set(this: HTMLTemplateElement, value: string) {
          html?.set?.call(this, value);
          for (const element of this.content.querySelectorAll('*')) {
            element.toggleAttribute('data-from-server', true);
          }
        },
      });
    });
    await open(page, '/');

    for (const [link, heading, data] of [
      ['Three Tarns', 'Three Tarns', [FROM_SERVER, FROM_SERVER]],
      ['How it works', 'How a navigation works', []],
      ['Trails', 'Open a trail', [FROM_SERVER]],
    ] as const) {
      await page.getByRole('link', { name: link, exact: true }).first().click();
      await expect(title(page)).toHaveText(heading);
      // Every part is in once each block says who answered its request.
      await expect(answers(page)).toHaveText([...data]);

      const routed = main(page).locator(':scope > :not(platform-router-outlet)');
      await expect(routed, `${heading}: one page in the outlet`).toHaveCount(1);
      const all = await routed.locator('*').count();
      expect(all, `${heading}: elements`).toBeGreaterThan(20);
      await expect(routed.locator('[data-from-server]'), `${heading}: from the server`).toHaveCount(
        all,
      );
    }
  });

  test('back and forward fetch fragments too', async ({ page }) => {
    await open(page, '/');
    await main(page).getByRole('link', { name: 'Three Tarns' }).click();
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await menu(page, 'How it works').click();
    await expect(title(page)).toHaveText('How a navigation works');

    await page.goBack();
    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    await expect(log(page).first()).toContainText('API requests from the browser: 0');

    await page.goForward();
    await expect(title(page)).toHaveText('How a navigation works');
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
  });

  test('leaving a page while its parts arrive', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await main(page).getByRole('link', { name: 'Granite Steps' }).click();
    // The trail is in after 250 ms, its reports after 600: they are still out.
    await expect(title(page)).toHaveText('Granite Steps');
    await menu(page, 'How it works').click();

    await expect(title(page)).toHaveText('How a navigation works');
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    await fragmentAt(fragments, '/_fragment/how');

    await page.goBack();
    await expect(title(page)).toHaveText('Granite Steps');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });
});

test.describe('when the browser renders the page itself', () => {
  test('a link with renderOn="browser" fetches no fragment', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await main(page).getByRole('link', { name: 'Heron Marsh, in the browser' }).click();

    await expect(title(page)).toHaveText('Heron Marsh Boardwalk');
    await expect(answers(page)).toHaveText([FROM_BROWSER, FROM_BROWSER]);
    await expect(log(page).first().locator('.tag')).toHaveText('browser');
    await expect(log(page).first()).toContainText('renderOn="browser"');
    expect(paths(fragments)).toEqual([]);
  });

  test('a link with renderOn="server" fetches one', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await main(page).getByRole('link', { name: 'Heron Marsh, from the server' }).click();

    await expect(title(page)).toHaveText('Heron Marsh Boardwalk');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    expect(paths(fragments)).toEqual(['/_fragment/trail/5']);
  });

  test('a route the router reuses keeps its component', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/trail/2');
    await main(page).getByRole('link', { name: 'Next: Mill Valley Loop' }).click();

    await expect(title(page)).toHaveText('Mill Valley Loop');
    await expect(log(page).first()).toContainText('The router kept the component');
    await expect(answers(page)).toHaveText([FROM_BROWSER, FROM_BROWSER]);
    expect(paths(fragments)).toEqual([]);
  });

  test('with fragments switched off, every page is the browser’s', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await page.getByRole('button', { name: 'Fragments: on' }).click();
    await main(page).getByRole('link', { name: 'Three Tarns' }).click();

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_BROWSER, FROM_BROWSER]);
    await expect(log(page).first()).toContainText('Fragments are switched off');
    expect(paths(fragments)).toEqual([]);
  });
});
