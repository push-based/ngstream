/**
 * Crawlers are refused before anything is rendered. Every page here is
 * rendered on request, and the cast and recommendation links lead to an
 * endless number of them, so one crawler can spend the Worker's whole CPU
 * allowance. `public/robots.txt` asks them not to come; this is for the ones
 * that come anyway.
 *
 * They are told by name (`isCrawler`), and the ones that pass for a browser by
 * what no browser does (`isDisguisedCrawler`).
 */

/**
 * What a crawler calls itself. Most carry `bot`, `crawl` or `spider` in their
 * name; the rest are the ones that don't (Meta's AI crawler, Yahoo, the
 * Internet Archive, and so on).
 */
const CRAWLER =
  /bot|crawl|spider|slurp|scrapy|externalagent|externalfetcher|googleother|ia_archiver|anthropic-ai|cohere-ai|omgili|bytedance|yandex|mediapartners/i;

/**
 * Fetchers that make one request when someone shares a link, to draw its
 * card. Several have `bot` in their name, and they are not crawling.
 */
const LINK_PREVIEW =
  /facebookexternalhit|twitterbot|slackbot|linkedinbot|discordbot|telegrambot|whatsapp|skypeuripreview|mastodon|bluesky|iframely|embedly/i;

/** Whether a request's `User-Agent` is a crawler's. */
export function isCrawler(userAgent: string | null): boolean {
  return !!userAgent && CRAWLER.test(userAgent) && !LINK_PREVIEW.test(userAgent);
}

/** The answer a crawler gets instead of a page. */
export function crawlerRefused(): Response {
  return new Response('Crawlers are not served here. See /robots.txt.\n', {
    status: 403,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

/**
 * Set by a script in `index.html`, so whoever has it ran a page of this app. It
 * says nothing else, and ends with the browser's session.
 */
const RAN_A_PAGE = /(?:^|;\s*)ran-a-page=1(?:;|$)/;

/**
 * Whether a page load comes from a crawler that sends a browser's headers from
 * a new address each time. It follows the links in the HTML, so it says it
 * comes from a page of this app, and yet it never ran one: a browser that was
 * on that page has its cookie. A first visit, a shared link and a search result
 * have no page of this app as their `Referer`, and are not in question.
 */
export function isDisguisedCrawler(request: Request): boolean {
  const referer = request.headers.get('referer');
  return (
    !!referer &&
    URL.parse(referer)?.host === new URL(request.url).host &&
    !RAN_A_PAGE.test(request.headers.get('cookie') ?? '')
  );
}

/**
 * The answer it gets: the page before anything is rendered into it, which has
 * no links to follow. A visitor who refuses cookies looks the same from here,
 * and for them the app starts from it and renders the page in the browser.
 */
export async function unrenderedPage(request: Request, assets: Fetcher): Promise<Response> {
  const page = await assets.fetch(new URL('/index.html', request.url));
  const headers = new Headers(page.headers);
  headers.set('cache-control', 'no-store');
  return new Response(page.body, { status: page.status, headers });
}
