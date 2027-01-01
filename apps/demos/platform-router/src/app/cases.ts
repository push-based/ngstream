/** Who renders the page a click leads to. */
export type By = 'browser' | 'server';
export const BOTH: readonly By[] = ['browser', 'server'];

/** One kind of page, to open with either navigation. */
export interface Case {
  /** Its URL is `/<path>/<by>`. */
  path: string;
  /** What the URL ends with, for a case with more than one page: the one a link leads to. */
  inner?: string;
  /** Whether it, or a part of it, is loaded before the click. */
  ahead?: boolean;
  name: string;
  about: string;
  /** What a click waits for. */
  waits: Record<By, string>;
}

export const CASES: readonly Case[] = [
  {
    path: 'plain',
    name: 'Plain page',
    about: 'Its code is loaded already, and it has no data.',
    waits: {
      browser: 'Nothing to wait for: the browser has all it needs.',
      server: 'Waits for the HTML. The server only adds a wait here.',
    },
  },
  {
    path: 'lazy',
    name: 'Lazy code',
    about: 'Its code is loaded when you open it. It has no data.',
    waits: {
      browser: 'Waits for the code.',
      server: 'Waits for the code and the HTML, both at the same time.',
    },
  },
  {
    path: 'data',
    name: 'Data',
    about: 'Its code is loaded already. It needs data.',
    waits: {
      browser: 'Shows the page at once, then waits for the data.',
      server: 'Waits for the HTML, which has the data in it.',
    },
  },
  {
    path: 'lazy-data',
    name: 'Lazy code and data',
    about: 'Its code is loaded when you open it, and it needs data.',
    waits: {
      browser: 'Waits for the code, and then for the data.',
      server: 'Waits for the code and the HTML at the same time. The data is in the HTML.',
    },
  },
  {
    path: 'parts',
    name: 'Sent in parts',
    about: 'Lazy code and data again. The server sends the page before its data is there.',
    waits: {
      browser: 'Waits for the code, and then for the data.',
      server:
        'Waits for the code. The page is there first, and its data follows in the same answer.',
    },
  },
  {
    path: 'nested',
    inner: 'one',
    name: 'Nested pages',
    about: 'A page with pages inside it. A click can change the inner page only.',
    waits: {
      browser: 'Open the other inner page: the browser renders it, then waits for its data.',
      server: 'Open the other inner page: the server renders that one alone, data included.',
    },
  },
  {
    path: 'item',
    inner: '1',
    name: 'Next item',
    about: 'One page for every item. A click changes only the number in its URL.',
    waits: {
      browser: 'Open another item: the router keeps the page, and the browser loads the data.',
      server:
        'Open another item: the route says that each one is a page of its own, so the server renders it.',
    },
  },
  {
    path: 'skeleton',
    ahead: true,
    name: 'Skeleton loaded ahead',
    about: 'Lazy code and data again. Its code and loading state are loaded before you click.',
    waits: {
      browser:
        'Its code was loaded ahead, by Angular, and makes the loading state. The click waits for the data.',
      server:
        'Its loading state was loaded ahead, once for every link to this route. The click waits for the data.',
    },
  },
  {
    path: 'ahead',
    ahead: true,
    name: 'Loaded ahead',
    about: 'Lazy code and data again, but loaded before you click.',
    waits: {
      browser: 'Its code was loaded ahead, by Angular. The click still waits for the data.',
      server: 'Everything was loaded ahead, while the link was in view. The page just switches.',
    },
  },
  {
    path: 'kept',
    name: 'Kept for a minute',
    about: 'Its code is loaded already. Its data is the same for everyone, so a render is kept.',
    waits: {
      browser: 'Waits for the data, each time you open it.',
      server:
        'Waits for the HTML the first time. It is then kept for a minute, and no click waits.',
    },
  },
];

export const urlOf = ({ path, inner }: Case, by: By): string =>
  `/${path}/${by}${inner === undefined ? '' : `/${inner}`}`;
