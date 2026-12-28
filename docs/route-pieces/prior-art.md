# Route pieces: what others do

> **Read on 2026-12-26**, from documentation and source. Nothing below was run.
> This page is the summary. The three reports have the quotes, the links to the
> lines read, and a list of what could not be verified:
>
> - [prior-art-react.md](prior-art-react.md): Next.js (Partial Prerendering,
>   Cache Components, the client's segment cache), React's streaming and
>   hydration, React Router, TanStack.
> - [prior-art-frameworks.md](prior-art-frameworks.md): SvelteKit, Solid, Qwik,
>   Astro, Nuxt and Nitro, Marko, Fresh, Analog and Angular, Rails, Django,
>   LiveView, Livewire, Turbo, htmx, Unpoly.
> - [prior-art-platform.md](prior-art-platform.md): HTTP caching and `Vary`, ESI,
>   declarative partial updates, Cloudflare, other edge platforms, composition
>   servers.
>
> The design they are compared with is in the [README](README.md).

## 1. Is there precedent?

Not for the whole of it. **No framework or gateway that was read stores rendered
HTML per route level and joins the levels in one streamed response.** Each part
of the idea exists somewhere:

| part of the idea                               | who has it                                         | how far it goes                                                                                                                          |
| ---------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| stored HTML and a fresh render in one response | Next.js Partial Prerendering                       | one stored shell and one resumed render; always two parts                                                                                |
| a route level as a unit with its own variance  | Next.js, on the client                             | the segment cache keeps payload per segment and reuses it for every value of a parameter the segment did not read; it is not server HTML |
| levels fetched and skipped one by one          | SvelteKit, Qwik, React Router, TanStack            | data only; the HTML is rendered whole                                                                                                    |
| nested stored HTML                             | Rails (Russian-doll caching), nuxt-multi-cache     | inside one buffered render; no streaming                                                                                                 |
| variance declared before rendering             | Nitro (`varies`), Qwik (`search`), `Netlify-Vary`  | for a whole response or a loader, not a level                                                                                            |
| fragments from several origins in one stream   | Zalando Tailor, Cloudflare's piercing gateway, ESI | each fragment whole, mostly in a fixed order; no hydration across them                                                                   |
| hydration while HTML still arrives             | React, Solid 2                                     | defined races; Solid's own audit found most of its invariants broken at the time                                                         |
| rendering one page in several processes        | nobody found                                       | the two-part resume of Next.js is the only shape in use                                                                                  |

So the spike's result, pieces from several processes hydrating as one Angular
application, is not a copy of something that exists. That cuts both ways: there
is no proof from production that it holds at scale, and nobody else's mistakes
to learn the last third from.

## 2. Next.js, the closest

What Partial Prerendering does, in the terms of this design:

- **The response is two streams joined**: the stored shell, then a render that
  resumes it. The resume is a second invocation, which gets the shell's
  "postponed state" in its request body.
- **A stored entry is more than HTML**: shell, postponed state, headers, status
  and lifetimes, written together. The same as the piece record here (markup,
  hydration data, state, head).
- **The status is fixed when the shell goes out.** A later "not found" renders
  the not-found page and adds `noindex`; a later redirect becomes a meta
  redirect. A real 404 has to be decided before the page renders.
- **The author does not declare variance.** The key is derived, and reading a
  request value inside a cached scope is an error. What is per visitor stays out
  of the shared store.
- **Partial shells per level are stored for parameters**: for
  `/[category]/[product]` the build keeps a shell with the category known and
  the product a hole. This is the nearest thing to a stored layout with a hole.
- **Crawlers that do not run scripts get another path**, chosen by User-Agent:
  no shell, a complete head.
- **Small levels are merged**: a small parent segment travels with its child
  (2048 bytes a segment). A piece of a few hundred bytes may not be worth a key.

Where this design differs on purpose: variance is declared, a level is a stored
unit on the server, and any number of levels may be missing and rendered apart.

## 3. Lessons taken

Each with where the spike stands.

**The key**

1. **Declare variance, and let a piece see only what it declared.** Nitro
   removes the query string, cookies and unlisted headers from a cached
   handler's request; Qwik filters a loader's URL; SvelteKit and Rails throw.
   The key and the inputs then cannot drift. _The spike declares and does not
   enforce: its largest gap._
2. **Named dimensions, not raw headers.** `Vary` works on whole headers and
   `Vary: Cookie` is in effect "never cache". `Key` and `Variants`, which named
   parts of a header, expired as drafts. Use `locale`, `signedIn`, `user`,
   derived from the request at the gateway. _The spike does this._
3. **The build in every key**, and a fallback to a whole render on a mismatch.
   _In the key; no fallback._
4. **Plan and render from one route match.** Angular CLI issue 33555 shows
   `@angular/ssr` taking the render mode from one route while the router renders
   another. _The spike's plan is made by Angular's router, so there is one
   matcher._
5. **A level must be blind to what changes below it.** An active link or a
   breadcrumb in a layout makes the layout differ per child. Next.js forbids
   layouts from reading search params for this reason. _Not addressed: the
   spike's layout has no active link._

**The record**

6. **Markup, hydration data, state, head, status and styles are one entry,
   written together.** _All but status and styles._
7. **The head is data of the piece.** Rails loses `content_for` in a cached
   fragment and nuxt-multi-cache loses `useHead` in a cached component: the same
   bug, a side effect that only exists if code runs. _The spike records and
   replays title and meta._
8. **Do not put transfer state fetched with credentials in a shared piece.**
   _Not built._

**The response**

9. **One piece decides status and head, and is waited for when that matters.**
   Tailor calls it the primary fragment. Hold the head for routes that need it,
   patch on the client for the rest, give crawlers a complete render. _The spike
   has the knob (`waitHead`) and no rule._
10. **Whole pieces in arrival order.** Tailor's async fragments; the opposite is
    concatenating streams, where one slow part blocks the rest. _The spike does
    this._
11. **A parent before its children, or a script that parks an early child.**
    The declarative `<template for>` proposal cannot park one. _The spike's
    runtime parks._
12. **After the first byte, a failing piece can only fall back or cut the
    response.** Decide the fallback per piece before asking for it. _The spike
    falls back to rendering in the browser._
13. **The joined document is `private` unless every piece is public.** It mixes
    several variances; a cache outside must not keep it under the URL. Nuxt and
    Analog turn the response cache off when streaming. _Not set._

**Hydration**

14. **Write the invariants down and test each.** From Solid 2: a node is claimed
    once; "stable" counts every piece still on the way; a late record never
    lands on content it no longer belongs to. From React: an update that reaches
    a piece before it hydrated has a defined outcome. _The spike tests arrival
    orders and the late title; it does not test an update into an unhydrated
    piece._

**Running it**

15. **A Durable Object does not deduplicate renders.** Its gates cover storage
    operations only. Keep the running render as a promise in memory.
16. **Do not serve hits from a Durable Object.** One location, one thread. Use
    it to coordinate a miss and a replicated cache to read from.
17. **Measure Workers Cache first.** In front of a Worker entrypoint it keys by
    what the caller passes, is tiered and joins concurrent misses onto one
    stream. A piece per entrypoint call may need no storage code at all.
18. **Do not `tee()` a stream to store and send.** A piece is whole before it is
    written, so store that.
19. **Fan-out needs the Paid plan**: 10 ms of CPU and 50 subrequests on Free,
    and 32 Worker invocations a request on any plan.

## 4. What to avoid

- **A free key function next to declared variance.** Nitro's `getKey` shows how
  it reopens the leak the declaration closed.
- **Tracking reads to find the variance.** SvelteKit stops tracking when `load`
  returns; resolvers, `httpResource()` and `@defer` content read late. Tracking
  can check a declaration in development, it cannot replace it.
- **A guard inside a stored piece.** It does not run. Access is decided before
  the plan.
- **Expecting a late title in the head** for a client that runs no scripts.
- **Merging lifetimes of nested pieces by a hidden rule.** State it: a response
  is as public and as long-lived as its least piece.
