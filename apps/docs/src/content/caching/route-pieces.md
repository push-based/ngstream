> [!WARNING]
> Research. None of this is in a package, and there is no API to use. The
> drawings show what a spike does: `docs/route-pieces` in the repository has its
> code, the checks it passed and what it does not do.

The [server render cache](overview.md) keeps a component with everything inside
it. That is a whole subtree, so it is often more than you want or less: a layout
cannot be kept without the page in it. Route pieces cut a page where the router
already does, at its outlets.

A page of a routed app is a chain of components, one inside the other: the
shell, a layout, the page. Each of them is a **piece**: its own markup, with a
hole where its outlet is. Each depends on something else. The shell is the same
for everyone who reads one language, the account layout for one visitor, an
order for everyone who may see it. So each piece is kept under what it depends
on, and a response is put together from pieces.

<!-- figure piece-store -->

The fifth request is the point. Nobody ever rendered that page, and nothing is
rendered for it. A cache of whole pages keeps one entry per visitor and order,
and would have rendered all five.

## Saying what a piece depends on

In the spike a route says it, in its data:

```ts
export const routes = [
  {
    path: 'account',
    component: AccountLayout,
    data: { piece: { vary: ['user'] } },
    children: [
      {
        path: 'orders/:id',
        component: OrderPage,
        data: { piece: { vary: ['param:id'], isolated: true } },
      },
      { path: 'profile', component: ProfilePage, data: { piece: { vary: [] } } },
    ],
  },
];
```

`vary` names what the piece's markup depends on: a value of the request, or a
route parameter. A piece also inherits what the pieces around it depend on,
since it can read what they provide. The profile page says nothing and is still
kept per visitor. `isolated` says the piece reads nothing from above: order 7
is kept once, whoever asked.

From this and the URL the server makes a key for every level before it renders
anything. So it knows, for each request, which pieces it has and which it must
render.

## One piece, rendered on its own

A missing piece is rendered alone. The levels around it run, so their providers
and resolvers are there, and build no markup. A piece that is rendered alone can
be rendered somewhere else: in another process, another Worker, a Durable
Object.

<!-- figure piece-renderers -->

In the spike the three renderers are separate processes that share nothing. A
piece carries its own hydration data, numbered from zero, and the browser fits
the numbers together.

## In any order

Pieces are sent as they are ready, not from the outside in. Whatever is stored
goes out at once, and a rendered piece follows when its render is done. The hard
case for hydration is a piece that arrives before the one around it:

<!-- figure piece-arrival -->

What keeps this safe is one rule. Until Angular takes a piece, it sits inside
its parent's outlet element or is kept aside, where the parent's hydration does
not look. An outlet whose piece is on the way creates nothing and waits. If the
response ends and the piece never came, the outlet renders the component in the
browser, as it would without a server.

The spike was checked in headless Chrome in 13 orders of arrival, each twice: a
piece before Angular starts and after, a child before its parent, the shell
last, a piece that never comes, a click while pieces are still arriving. In all
26 runs every element the server sent was kept and hydrated.

## The title, replayed

A stored piece does not run, so its `Title` and `Meta` calls do not run either.
What a piece set in the head is recorded with it and done again: on the server
before the first byte when the piece is stored, and by the inline script when
the piece arrives later. Once Angular runs, the app owns the head, and a late
piece's record is dropped. Otherwise a slow piece of a page the visitor has left
would change the title of the page they are on. The spike did exactly that
before a check caught it.

## A click

A click is the same request for fewer levels. The browser keeps the levels that
both pages share and asks for the rest.

<!-- figure piece-click -->

## What is not there

- Component styles and the answers of HTTP requests do not travel with a piece
  yet.
- Every response is a 200. A stored shell is sent before the page is known, so a
  404 or a redirect has to be decided earlier.
- A guard inside a stored piece does not run.
- A piece that reads something it did not declare is kept under the wrong key,
  and nothing notices.
- A stored page under a layout that is still being rendered arrives early and is
  shown late: the store saved its render, not its place.
- A stored piece has no lifetime. A listing that should be dropped when it is a
  minute old, inside a shell that is kept for a week, is the next thing a piece
  would declare beside what it depends on.
- A page for one movie out of thousands is a miss for every new id, although
  its layout is the same for all of them. Its loading form, with every block
  showing a skeleton, could be stored once for the route and sent at once, with
  only the blocks rendered after it. For a click the platform router does that
  now: [Fetch pages ahead](../platform-router/fetch-ahead.md). For a page load,
  a gateway in front of the movie browser showed that it hydrates; a streamed
  page's render cannot yet be told that its first part was already sent.
- Nothing has run on a Worker.

No framework that was read for this keeps rendered HTML per route level and
joins the levels in one response. Next.js comes closest, with one stored shell
and one render.
