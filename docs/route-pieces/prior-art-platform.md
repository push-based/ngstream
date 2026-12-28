# Route pieces: the web platform, HTTP and edge infrastructure

> **Research, 2026-12-26.** Nothing in `packages/` does this. The question: what do HTTP, the browser and edge platforms already give a design where each level of the matched route chain is a cached piece of HTML with one hole, pieces are rendered concurrently (later in separate Durable Objects or Workers) and streamed into one response. This record adds to, and does not repeat, [prior-art.md](/Users/Christopher.Holder/Projects/angular-stream/docs/partial-html-updates/prior-art.md) ("Micro-frontend composition", "HTML over the wire"), [web-fragments-stream.md](/Users/Christopher.Holder/Projects/angular-stream/docs/partial-html-updates/web-fragments-stream.md), the platform [README](/Users/Christopher.Holder/Projects/angular-stream/docs/partial-html-updates/README.md) (Declarative Partial Updates, sections 1 and 5) and [docs/out-of-order-streaming](/Users/Christopher.Holder/Projects/angular-stream/docs/out-of-order-streaming/README.md). Every quote was read on the date above from the page linked after it. Source code links are pinned to the commit read. "Lessons for route pieces" is my analysis and is marked as such. Application frameworks are out of scope.

## Findings

- **Cloudflare now has a cache in front of a Worker entrypoint, keyed by what the caller passes.** Workers Cache keys by entrypoint, path and query, Worker version and "The invocation's `ctx.props`, when the Worker is invoked through a service binding or RPC" ([cache keys](https://developers.cloudflare.com/workers/cache/cache-keys/)). It is tiered, collapses concurrent misses and joins waiting requests "to the in-flight response stream" ([Workers Cache](https://developers.cloudflare.com/workers/cache/)). A piece's variance maps onto `ctx.props` or `cf.cacheKey`. The earlier records do not mention it. Test it before building a Durable Object per piece key.
- **A Durable Object is not single-flight for a render.** "Input gates only protect during storage operations. Non-storage I/O like `fetch()` or writing to R2 allows other requests to interleave" ([rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)). Two requests for one missing piece both enter the object; deduplication must be an in-memory promise.
- **`Vary` is the only standard for "this response depends on X", and X is a whole request header.** Vary "expands the cache key required to match a new request to the stored cache entry" ([RFC 9110 §12.5.5](https://www.rfc-editor.org/rfc/rfc9110.html#name-vary)). `Key` and `Variants`, the drafts that allowed "this cookie" or buckets of values, expired.
- **So each platform has its own variance vocabulary**: `Netlify-Vary` (query, header, language, country, cookie), Cloudflare cache-key templates and `ctx.props`, Fastly `vcl_hash`, CloudFront cache policies. Deno Deploy lists `Deno-Vary` as "(Coming soon)". Vercel has none and will not cache `Vary: Cookie`.
- **Tags are the standard for invalidation.** `Cache-Groups` is RFC 9875 (October 2025); `Cache-Tag` (Cloudflare, Netlify, Deno) and `Vercel-Cache-Tag` are the deployed forms.
- **No gateway found interleaves fragments by arrival while they stream.** Cloudflare's piercing gateway fetches in parallel, then concatenates in a fixed order. Zalando Tailor emits each async fragment whole, in completion order. ESI and SSI emit in document order, and Fastly VCL and open-source Varnish also fetch one include at a time.
- **After the head is sent, a failing piece cannot change the status.** Varnish: "the only way to signal that something is amiss, is to close the connection in the HTTP/1 case or reset the stream for h2 sessions" ([Varnish ESI](https://www.varnish.org/docs/users-guide/esi/)). Tailor names one fragment `primary`, which "sets the response code of the page".
- **The browser can place nested pieces and head content without script.** A `<template for>` patch can contain a new `<?marker>`, and a patch that is a direct child of `<body>` may target markers in `<head>` ([patching explainer](https://github.com/WICG/declarative-partial-updates/blob/main/patching-explainer.md)). A patch whose marker does not exist yet is not parked, so a child must not be sent before its parent.
- **Fan-out limits are generous on Paid and tight on Free.** Subrequests: 50 per request on Free, 10,000 on Paid. CPU: 10 ms on Free. "A single request has a maximum of 32 Worker invocations, and each call to a Service binding counts towards this limit" ([service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)). Six connections may wait for response headers at once.
- **A Durable Object stays where it was first created.** "Durable Objects do not currently change locations after they are created" ([data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)). An object per piece key is one global home for that piece; a hit from another continent pays a round trip that a tiered cache would not.
- **Streams cross isolates with back-pressure, and each call is billed.** RPC supports "ReadableStream and WritableStream, with automatic streaming flow control" ([RPC](https://developers.cloudflare.com/workers/runtime-apis/rpc/)); each method call on a Durable Object stub "is its own RPC session and therefore a single billed request" ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)).
- **Vercel serves Partial Prerendering the way route pieces would serve a cached root**: shell from the CDN, and "your function renders the dynamic holes in parallel ... The function output streams into the same response as it completes" ([Vercel PPR](https://vercel.com/docs/partial-prerendering)). One shell and one function, not N pieces.
- **Prerendered pages keep the user state they were rendered with.** Chrome's answer is `Clear-Site-Data` with `prefetchCache` and `prerenderCache`, for "a login or logout API" ([Chrome prerender](https://developer.chrome.com/docs/web-platform/prerender-pages)).

## A1. HTTP variance and caching

**Vary.** "The 'Vary' header field in a response describes what parts of a request message, aside from the method and target URI, might have influenced the origin server's process for selecting the content of this response" ([RFC 9110 §12.5.5](https://www.rfc-editor.org/rfc/rfc9110.html#name-vary)). A cache "MUST NOT use that stored response without revalidation unless all the presented request header fields nominated by that Vary field value match those fields in the original request" ([RFC 9111 §4.1](https://www.rfc-editor.org/rfc/rfc9111.html#name-calculating-cache-keys-with)). Its limits:

- It names header fields, not parts of them. `Vary: Cookie` means the whole cookie header.
- Matching is close to byte equality: normalization is allowed only "in a way that is known to have identical semantics" (RFC 9111 §4.1).
- `Vary: *` "always fails to match" (same section).

**Key (expired).** `draft-ietf-httpbis-key-01` (Fielding, Nottingham, 2016) is "Expired" ([datatracker](https://datatracker.ietf.org/doc/draft-ietf-httpbis-key/)). It names the problem route pieces has: "Vary does not work as well when the criteria for selecting a response are specific to the resource. For example, if the nature of the response depends upon the presence or absence of a particular Cookie". Its syntax reads like a variance declaration: `Key: cookie;param=_sess;param=ID`, with `substr`, `partition` and `match` modifiers to bucket values ([draft text](https://www.ietf.org/archive/id/draft-ietf-httpbis-key-01.txt)).

**Variants (expired).** `draft-ietf-httpbis-variants-06` (Nottingham, 2019) is "Expired" too ([datatracker](https://datatracker.ietf.org/doc/draft-ietf-httpbis-variants/)). It listed the available representations so that a cache could choose one without asking the origin ([draft text](https://www.ietf.org/archive/id/draft-ietf-httpbis-variants-06.txt)).

**No-Vary-Search** goes the other way, for the query string, and is finishing: draft 11 (2026-11-17) is in the RFC Editor queue ([datatracker](https://datatracker.ietf.org/doc/draft-ietf-httpbis-no-vary-search/)). It "allows origin servers to signal to caches that certain parts of the query component do not semantically affect the served response", for example `No-Vary-Search: params=("utm_source" "utm_medium" "utm_campaign")` ([draft text](https://www.ietf.org/archive/id/draft-ietf-httpbis-no-vary-search-11.txt)).

**Available-Dictionary** (RFC 9842, September 2025) added no variance mechanism. It uses Vary: "If the response is cacheable, it MUST include a 'Vary' header", shown as `Vary: accept-encoding, available-dictionary` ([RFC 9842](https://www.rfc-editor.org/rfc/rfc9842.html)).

**Freshness and targeting.**

- `stale-while-revalidate` "indicates that caches MAY serve the response in which it appears after it becomes stale, up to the indicated number of seconds" ([RFC 5861](https://www.rfc-editor.org/rfc/rfc5861.html), 2010, with `stale-if-error`). On Cloudflare "`s-maxage` disables `stale-while-revalidate`" ([Cache-Control](https://developers.cloudflare.com/cache/concepts/cache-control/)).
- `CDN-Cache-Control` is RFC 9213 (2022): a field with "the same semantics as the Cache-Control response header field" but "a distinct field name that indicates the target for its cache directives" ([RFC 9213](https://www.rfc-editor.org/rfc/rfc9213.html)). Vendor forms: `Cloudflare-CDN-Cache-Control`, `Netlify-CDN-Cache-Control`, `Vercel-CDN-Cache-Control`, `Deno-CDN-Cache-Control`.
- `Surrogate-Control` is its 2001 predecessor, from the same W3C Note family as ESI: it "allows origin servers to dictate how surrogates should handle response entities" ([Edge Architecture Specification](https://www.w3.org/TR/edge-arch/)). Cloudflare still reacts to it ([CDN-Cache-Control](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/)).

**Tags.** RFC 9875 (HTTP Cache Groups, October 2025): "The Cache-Groups response header field is a List of Strings ... Each member of the List is a value that identifies a group that the response belongs to", and "A cache that invalidates a stored response MAY invalidate any stored responses that share groups" ([RFC 9875](https://www.rfc-editor.org/rfc/rfc9875.html)). Deployed forms: Cloudflare `Cache-Tag`, "1,000 tags per cached resource", purge by tag on every plan ([purge by tags](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-tags/), [availability](https://developers.cloudflare.com/cache/how-to/purge-cache/)); `Vercel-Cache-Tag` ([Vercel CDN cache](https://vercel.com/docs/caching/cdn-cache)); `Deno-Cache-Tag` ([Deno Deploy](https://docs.deno.com/deploy/reference/caching/)).

**Custom cache keys at CDNs.**

- **Cloudflare zone cache.** It ignored Vary until 2026-07-02, when Vary became a Cache Rules setting on all plans ([changelog](https://developers.cloudflare.com/changelog/post/2026-07-02-vary-for-cache-rules/)) with an action per header: `normalize`, `passthrough` or `bypass` ([Vary](https://developers.cloudflare.com/cache/concepts/vary/)). Keys from headers, cookies, device type, country and language are Cache Rules settings, mostly Enterprise ([settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)). `cf.cacheKey` on an outgoing `fetch()` needs Enterprise, but "On Workers Cache subrequests through `ctx.exports`, `cf.cacheKey` is available on all plans" ([Request](https://developers.cloudflare.com/workers/runtime-apis/request/)).
- **Fastly.** `vcl_hash` builds the key from `req.url` and `req.http.host`, and Fastly prefers Vary: "Using the `Vary` header mechanism is generally a better technique than modifying the hash, and would be suitable for use cases like variations based on requested language, user location, or login state" ([vcl_hash](https://www.fastly.com/documentation/reference/vcl/subroutines/hash/)). Inferred: the pattern is to reduce a cookie to a small custom request header at the edge and vary on that.
- **Netlify.** "The `Netlify-Vary` header takes a set of comma-delimited instructions for what parts of the request to vary cache keys on", for example `Netlify-Vary: cookie=ab_test|is_logged_in` or `Netlify-Vary: language=en|es+pt|da+nl+de` ([Netlify caching](https://docs.netlify.com/build/caching/caching-overview/)). It is the closest deployed thing to `Key`.
- **Vercel.** Vary only, and "Vercel's CDN doesn't cache a response whose `Vary` names one of these headers", listing `Cookie` ([Vercel CDN cache](https://vercel.com/docs/caching/cdn-cache)).
- **CloudFront.** A cache policy sets "the HTTP headers, cookies, and query strings that CloudFront includes in the cache key" ([CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/controlling-the-cache-key.html)).

## A2. ESI and SSI

ESI 1.0 (W3C Note, 2001-08-04) is the model route pieces repeats: "a template containing fragments", where fragments "can be assigned their own cacheability and handling information. For example, a cache time-to-live (TTL) of several days could be appropriate for the template, but a fragment containing a frequently-changing story or ad may require a much lower TTL" ([ESI](https://www.w3.org/TR/esi-lang/)). Failure handling is `alt` and `onerror="continue"`, after which processors "delete the include element silently". The note says nothing about parallel fetching or streaming. On variance it only says processors "may use the original request's headers (e.g., Cookie, User-Agent, etc.)" for each include, and that fragment response headers "should not influence the assembled page".

Who runs it today:

| Processor             | Directives                                                                             | Fetching                                                                                                                                                                              | Notes                                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fastly VCL            | "include", "comment", "remove"                                                         | "processed sequentially, not concurrently"                                                                                                                                            | depth 5, 256 fragments per request; the response must be uncompressed ([Fastly](https://www.fastly.com/documentation/reference/vcl/statements/esi/)) |
| Fastly Compute        | the `esi` crate: "a subset of Akamai ESI 5.0", with `alt`, `onerror`, `maxwait`, `ttl` | "streams fragments to the client as soon as they are available"                                                                                                                       | "it is not possible to return a relevant status code for later errors once we have started streaming" ([fastly/esi](https://github.com/fastly/esi))  |
| Varnish (open source) | "esi:include", "esi:remove", `<!--esi ...-->`                                          | sequential: "Traditionally, all ESI includes in Varnish were fetched in sequential order" ([Varnish Enterprise](https://docs.varnish-software.com/varnish-enterprise/features/pesi/)) | a failing include is skipped by default ([Varnish](https://www.varnish.org/docs/users-guide/esi/))                                                   |
| Varnish Enterprise    | same                                                                                   | "issue backend fetches for all of them concurrently", default 10 in flight per level                                                                                                  | output stays in document order (inferred: includes are spliced at their tag)                                                                         |
| Cloudflare            | none built in                                                                          |                                                                                                                                                                                       | `HTMLRewriter` or a library does the same job in a Worker; `cloudflare/cloudflare-esi` was not found at the path tried                               |

Known problems, from those pages: no parallelism in the common implementations, no way to report a late failure except truncation, no compression before processing, and each include is a full client request to the service. Each fragment is cached under its own URL with its own TTL and Vary, which is the part worth copying.

**SSI in nginx** is the same idea one layer down. An include is a subrequest, so `proxy_cache` caches it by its own key. "Several requests specified on one page and processed by proxied or FastCGI/uwsgi/SCGI/gRPC servers run in parallel. If sequential processing is desired, the `wait` parameter should be used", and `stub` names a block "whose content will be output if the included request results in an empty body or if an error occurs" ([ngx_http_ssi_module](https://nginx.org/en/docs/http/ngx_http_ssi_module.html)). Output order is document order (inferred: the include is replaced in place).

## B3. Declarative partial updates

The README records status and syntax. What is new or matters for nesting:

- **Positions are both positive.** WebKit: "Out of order streaming", `position: support` ([WebKit/standards-positions#628](https://github.com/WebKit/standards-positions/issues/628), closed 2026-05-21). Mozilla: "Out of order streaming", `position: positive` ([mozilla/standards-positions#1369](https://github.com/mozilla/standards-positions/issues/1369), closed 2026-06-23). Chrome's docs page still shows support as Chrome 150 only for `<template for>` and 157 for the streaming methods ([Chrome docs](https://developer.chrome.com/docs/web-platform/declarative-partial-updates), last updated 2026-09-08). Polyfills exist: `template-for-polyfill`, and `html-setters-polyfill`, which "does not stream, and instead buffers and applies when complete".
- **The explainer changed after the README was written.** On 2026-12-14 it gained patching into SVG and MathML ([whatwg/html#13389](https://github.com/whatwg/html/pull/13389)).
- **A patch can carry the next hole.** The explainer's interleaving example: "An element can be patched multiple times and patches for different elements can be interleaved", with

  ```html
  <template for="search-results">
    <p>first result</p>
    <!-- a new marker is added at the end for the following patch -->
    <?marker name="search-results">
  </template>
  ```

  ([patching explainer](https://github.com/WICG/declarative-partial-updates/blob/main/patching-explainer.md)). A layout piece is the same shape: its patch holds its markup and a marker for its own outlet.

- **Order matters.** "Templates with a valid `for` attribute are not attached to the DOM, while templates that don't apply are attached to signal an error" (same explainer). A page piece that arrives before its layout piece finds no marker and is left as an inert `<template>`. Today's inline-script runtime can park such a piece; the declarative form cannot.
- **Scope.** "If the patching element is not a direct child of `<body>`, the target element has to have a common ancestor with the patching element's parent. The exception for `<body>` is to allow patching of `<head>` markers", and "The patch template has to be in the same tree (shadow) scope as the target element" (same explainer). Pieces appended at the end of `<body>` satisfy both.
- **Flashes.** The explainer names the tools: `<link rel="expect" href="#..." blocking="render">` and `hidden="while-loading"` "to avoid layout shifts, half-parsed subtrees, and flashes of unstyled content".

## B4. Declarative Shadow DOM and slots

The trick: the shell is a declarative shadow root with named `<slot>` elements holding fallback content; late content is appended as light-DOM children with a `slot` attribute, and the browser shows each child in its slot. "If you look at the page source you'll see that the html is in the order it was sent - not the order it was rendered in" ([lamplightdev, 2024-01-10](https://lamplightdev.com/blog/2024/01/10/streaming-html-out-of-order-without-javascript/)). Declarative shadow roots are "attached immediately when their opening `<template>` tag is encountered", and the feature has been Baseline since 2024-08-05 ([web.dev](https://web.dev/articles/declarative-shadow-dom)).

Limits for route pieces (inferred from how slotting works, except where quoted):

- Slotted content must be a child of the shadow host, so every late piece has to be appended inside the host element. The host cannot be closed until the last piece is sent.
- The DOM keeps arrival order; only rendering is reordered. Angular hydration walks the DOM, so it would see pieces as siblings of the shell instead of inside the outlet.
- Nesting needs a shadow root per level, and page styles do not cross a shadow boundary.
- "A `<template>` cannot be both" a patch and a shadow root (README §5.5), so the two mechanisms only compose by nesting.
- Safari buffers small early chunks: it "seems to have a higher threshold for when to trigger streaming - this seems to be around 512 bytes" (lamplightdev).

It is a no-JavaScript fallback for display, not a base for hydrated pieces.

## B5. Head, crawlers, prerender

- **Late head.** The only standard mechanism is the body-level patch above: Chrome's docs say processing instructions allow "this to be used in the `<head>`, for `<title>` updates, for example" ([Chrome docs](https://developer.chrome.com/docs/web-platform/declarative-partial-updates); the quote's dash is replaced by a comma). Without it, a script must set the title.
- **Googlebot renders.** "Googlebot queues all pages with a 200 HTTP status code for rendering ... Once Google's resources allow, a headless Chromium renders the page and executes the JavaScript", and "Google also uses the rendered HTML to index the page" ([Google Search Central](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), last updated 2026-03-04). A title placed by an inline script or patch is seen, after a delay that page does not bound. The status code is not fixable later: only 200 pages are queued.
- **Scrapers that do not render** read the bytes in order. Not confirmed from a primary source here; see "Not verified".
- **Speculation Rules.** A same-origin prerender is fetched with the user's cookies and kept until used, so it freezes the per-user cache key of that moment. "Speculations can also be cancelled using the Clear-Site-Data HTTP header with the `prefetchCache` and `prerenderCache` directives. This can be useful when state is changed on the server", in Chrome 138 and later ([Chrome prerender](https://developer.chrome.com/docs/web-platform/prerender-pages), last updated 2026-11-13). `No-Vary-Search` lets one prefetched response serve URLs that differ in ignorable parameters.
- `<link rel=expect>`, View Transitions and `moveBefore()` are in README §5.3 and §5.4; nothing to add.

## B6. Service-worker composition

The pattern: a service worker answers a navigation with a stream made of a cached header, a body from the network and a cached footer. Workbox ships it as `workbox-streams`: "we can write a service worker that always retrieves the header and footer markup instantly from the cache while requesting only the content from the network" ([Chrome, Workbox](https://developer.chrome.com/docs/workbox/faster-multipage-applications-with-streams), last updated 2022-05-16). It is a gateway with a plan, running in the browser. It needs navigation preload, because of service worker boot time: "It's usually around 50ms. On mobile it's more like 250ms", and preload sends `Service-Worker-Navigation-Preload: true` so the server can answer with only the body: "Just remember to add a `Vary: Service-Worker-Navigation-Preload` header" ([web.dev](https://web.dev/blog/navigation-preload), 2017). Navigation preload is in all three engines (same page).

Still recommended? The pages are online and unchanged since 2022 and 2017. Newer Chrome work goes the other way: the Service Worker Static Routing API (Chrome 123) exists so "the browser does not need to run a service worker only to fetch responses from a cache, or directly from the network" ([Chrome blog](https://developer.chrome.com/blog/service-worker-static-routing), 2024-03-18). It only helps repeat visits and never crawlers. The useful part is the request shape: a header that says "the client already has the shell, send the body piece", which the platform router already does with its own header.

## C7. Cloudflare

**Limits that bite** ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)):

| Limit                             | Free                                      | Paid                      |
| --------------------------------- | ----------------------------------------- | ------------------------- |
| CPU per invocation                | 10 ms                                     | 30 s default, up to 5 min |
| Subrequests per request           | 50                                        | 10,000, configurable      |
| Worker invocations in one request | 32                                        | 32                        |
| Connections waiting for headers   | 6                                         | 6                         |
| Memory per isolate                | 128 MB                                    | 128 MB                    |
| Wall time                         | none "while the client remains connected" | same                      |
| After the response                | `waitUntil` "up to 30 seconds"            | same                      |

"Once response headers arrive for a connection, it no longer counts toward the six-connection limit", and "Calling a service binding does not count towards simultaneous open connection limits". Cache API calls share the subrequest quota.

**Costs.** "Cloudflare does not bill for subrequests you make from your Worker", and a service binding call is billed as "One request (for the initial invocation of Worker A)" plus the CPU time of both ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)). Workers have "No charge or limit for duration", so a slow stream costs nothing extra. Durable Objects differ: $0.15 per million requests, and duration at $12.50 per million GB-s, "billed in wall-clock time as long as the Object is active", for 128 MB "regardless of actual usage" ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). My arithmetic: a 200 ms render is 0.0256 GB-s, about $0.32 per million renders, so the request fee per piece is the larger part.

**Durable Objects.**

- Concurrency: "single-threaded and cooperatively multi-tasked" ([concepts](https://developers.cloudflare.com/durable-objects/concepts/what-are-durable-objects/)). Input gates: "While a storage operation is executing, no events shall be delivered to the object except for storage completion events". Output gates: "When a storage write operation is in progress, any new outgoing network messages will be held back until the write has completed" ([Cloudflare blog, 2021-08-03](https://blog.cloudflare.com/durable-objects-easy-fast-correct-choose-three/)). A render awaits `fetch()`, which opens the input gate. `blockConcurrencyWhile()` would serialize requests; the docs say to use it "sparingly".
- Lifecycle: an idle object hibernates after 10 seconds if nothing is pending, or is evicted after "70-140 seconds of inactivity", and then "the in-memory state is discarded" ([lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)). A stored piece belongs in storage, not in a field. An in-flight stream keeps the object in memory and billed.
- Storage: SQLite inside the object, 10 GB per object, a string, BLOB or row up to 8 MB; the only backend on Free ([DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/)).
- Throughput: "An individual Object has a soft limit of 1,000 requests per second" (same page). A piece shared by all users, such as the root shell, puts all its traffic on one object.
- Location: created "in a data center close to where the initial `get()` request is made"; `locationHint` is "a best effort and not a guarantee" ([data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)).

**RPC and service bindings.** "When you use Service Bindings, there is zero overhead or added latency. By default, both Workers run on the same thread of the same Cloudflare server" ([service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)). So separate Workers on a binding isolate code; they do not add CPU. A `ReadableStream` returned over RPC is streamed "with appropriate flow control", ownership moves to the receiver, and `tee()` "may force the system to buffer bytes" ([RPC](https://developers.cloudflare.com/workers/runtime-apis/rpc/)). `ctx.exports` gives "loopback" bindings to a Worker's own entrypoints and Durable Object classes, and the caller can set `ctx.props` ([context](https://developers.cloudflare.com/workers/runtime-apis/context/)). Placement "only affects the execution of `fetch()` event handlers on a Worker's default entrypoint. It does not affect RPC methods" ([placement](https://developers.cloudflare.com/workers/configuration/placement/)).

**Where to keep a piece.**

| Store          | Scope                                                     | Concurrent misses                               | Notes                                                                                                                                                                             |
| -------------- | --------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cache API      | "do not replicate outside of the originating data center" | not collapsed                                   | no `stale-while-revalidate`, no tiered cache ([Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/))                                                         |
| KV             | central, cached at the edge after access                  | not collapsed                                   | eventual; 1 write per second per key; 25 MiB ([KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/), [limits](https://developers.cloudflare.com/kv/platform/limits/)) |
| Durable Object | one place, strongly consistent                            | only if coded                                   | 8 MB per value                                                                                                                                                                    |
| Workers Cache  | a tier per data center and a shared upper tier            | "runs your Worker once" per key per data center | keyed by `ctx.props`; tags, `invalidate()`; only `fetch()` handlers ([limitations](https://developers.cloudflare.com/workers/cache/limitations/))                                 |

Workers Cache details: the Worker version is in the key by default, so "cache hit rate resets on every deployment" ([cache keys](https://developers.cloudflare.com/workers/cache/cache-keys/)). That is what a piece cache needs, since `ngh` data depends on the build. "Durable Object invocations are never cached", "There is no API to pre-populate the cache", and "At launch, all Workers Caching responses are subject to the Free plan size limit" ([limitations](https://developers.cloudflare.com/workers/cache/limitations/)). Enabling it makes service-binding calls to that entrypoint billed requests ([Workers Cache](https://developers.cloudflare.com/workers/cache/)). `invalidate()` arrived on 2026-09-29 ([changelog](https://developers.cloudflare.com/changelog/post/2026-09-29-workers-cache-invalidate/)).

**Composition primitives.** `HTMLRewriter` inserts a `string | Response | ReadableStream` at an element, so it can pipe a piece into a hole while streaming, in document order; if a handler throws, "the client will see a truncated response" ([HTMLRewriter](https://developers.cloudflare.com/workers/runtime-apis/html-rewriter/)). `TransformStream` in Workers is an identity stream ([TransformStream](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/)); one writer on it is the merge point. Workers for Platforms dispatches to any Worker in a namespace, each in "untrusted mode" ([Workers for Platforms](https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/how-workers-for-platforms-works/)): that fits pieces owned by different tenants, not pieces of one app.

**Does Cloudflare show the fan-out and interleave?** No.

- "Cloudflare Workers and micro-frontends" (2022-10-20): child fragments are "all working in parallel to render their own HTML, streaming their results to the parent fragment, which combines them into the final response stream" ([blog](https://blog.cloudflare.com/better-micro-frontends/)). In the code the parent pipes each child at its place in the parent's own render ([fragmentHelpers.tsx](https://github.com/cloudflare/workers-web-experiments/blob/303d7ac7e90fc645f46c40389ffadb73bc366e4c/cloud-gallery/helpers/src/fragmentHelpers.tsx)): a tree of streams in document order.
- "Incremental adoption of micro-frontends" (2022-11-17): the gateway "makes two parallel sub-requests ... It then combines these two responses into a single response stream" ([blog](https://blog.cloudflare.com/fragment-piercing/)). The code awaits all fragment responses with `Promise.all`, then `concatenateStreams`, which "emits in order all the chunks emitted by the provided streams" ([piercing-gateway.ts L189-L200](https://github.com/cloudflare/workers-web-experiments/blob/303d7ac7e90fc645f46c40389ffadb73bc366e4c/productivity-suite/piercing-library/src/piercing-gateway.ts#L189-L200), [stream-utilities.ts L89-L120](https://github.com/cloudflare/workers-web-experiments/blob/303d7ac7e90fc645f46c40389ffadb73bc366e4c/productivity-suite/piercing-library/src/stream-utilities.ts#L89-L120)). The first byte waits for the headers of every fragment, and a slow first fragment holds back the rest.
- web-fragments: multiplexing was an idea on the stream, with no code (web-fragments-stream.md).

## C8. Other platforms

- **Vercel.** The framework emits "a static shell with placeholders where dynamic content goes, and the data your function needs to resume rendering the dynamic parts". At request time the CDN serves the shell and invokes the function at once: "even when the shell is served from the CDN cache, your function still runs to render the dynamic holes" ([Vercel PPR](https://vercel.com/docs/partial-prerendering), last updated 2026-11-10). Only Next.js is listed. Invalidation is by tag, "within 300 milliseconds". Fluid compute lets "multiple invocations ... share a single function instance" and supports `waitUntil` ([Fluid compute](https://vercel.com/docs/fluid-compute)). No custom variance header.
- **Netlify.** `Netlify-Vary` (A1); the `durable` directive stores a function response "in a shared cache called the durable cache" so "edge nodes that don't have the response locally cached check the durable cache"; `stale-while-revalidate` works on `Netlify-CDN-Cache-Control` ([Netlify caching](https://docs.netlify.com/build/caching/caching-overview/)).
- **Fastly Compute.** The cache is reachable as "a readthrough interface (HTTP cache interface) built into the fetch mechanism" and through "the simple or core cache interfaces" ([Fastly cache](https://www.fastly.com/documentation/guides/concepts/edge-state/cache/)); request collapsing combines "multiple requests for the same object into a single request to origin" ([request collapsing](https://www.fastly.com/documentation/guides/concepts/edge-state/cache/request-collapsing/)). The `esi` crate is its composition tool.
- **Deno Deploy.** `Deno-CDN-Cache-Control`, `Deno-Cache-Tag`, `Deno-Cache-Id`, and "Deno-Vary ... Extend cache variation beyond standard HTTP Vary semantics. (Coming soon)" ([Deno Deploy](https://docs.deno.com/deploy/reference/caching/)).
- **AWS.** Variance is a cache policy. Streaming is a Lambda feature through function URLs or `InvokeWithResponseStream` ([Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)). CloudFront Functions get "one call per invocation to an origin configured on the same distribution" at most, so they cannot compose ([CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/edge-functions-choosing.html)).

Documented custom variance beyond Vary: Netlify (`Netlify-Vary`), Cloudflare (cache-key templates, `ctx.props`, `cf.cacheKey`), Fastly (`vcl_hash`), CloudFront (cache policy), Deno (announced). Vercel: none.

## C9. Composition servers

- **Zalando Tailor** (archived; read at [985a8e4](https://github.com/zalando/tailor/tree/985a8e4856989d536c035b11d0a91029fc48dff8), as prior-art.md did). Adds to that record:
  - Fetching: "Tailor requests fragments in parallel and streams them as soon as possible, without blocking the rest of the page" ([README](https://github.com/zalando/tailor/blob/985a8e4856989d536c035b11d0a91029fc48dff8/README.md)).
  - Order: sync fragments stream at their place. Each `async` fragment is buffered whole and pushed when it ends, so async fragments come out in completion order, never interleaved chunk by chunk ([async-stream.js](https://github.com/zalando/tailor/blob/985a8e4856989d536c035b11d0a91029fc48dff8/lib/streams/async-stream.js)).
  - Status: `primary` "denotes a fragment that sets the response code of the page"; the head is held until that fragment answers, and its failure is a 500 ([request-handler.js](https://github.com/zalando/tailor/blob/985a8e4856989d536c035b11d0a91029fc48dff8/lib/request-handler.js)).
  - Slow or failing: `timeout`, "default is 3000" ms, and `fallback-src`, "URL of the fallback fragment in case of timeout/error". No redirects except from the primary.
  - Assets: a `Link` header per fragment, limited by `maxAssetLinks`, "defaults to `1`". Request headers are "filtered by default to avoid leaking information".
- **Mosaic** is the project Tailor belongs to, with Skipper as router (same README). No separate composer.
- **Podium** (client read at [852f785](https://github.com/podium-lib/client/tree/852f785195547abe0cc84455ab85a15338a8d0b0), 2026-12-04). Podlets are fetched in parallel by the layout's own `Promise.all`. Timeout: "Default: 1000" ms. Failure: "By default the client will never throw ... It will simply provide a fallback if it has one or an empty String", unless the podlet is registered `throwable`. The fallback is fetched ahead of time with the manifest, so it needs no request when the podlet is down. Assets carry a `scope` of `content`, `fallback` or `all` ([client README](https://github.com/podium-lib/client/blob/852f785195547abe0cc84455ab85a15338a8d0b0/README.md)). The layout module has no streaming document mode: its source mentions streams only for metrics ([layout.js](https://github.com/podium-lib/layout/blob/16a235c4702d922fe59a5e40235941f5c5a38bb8/lib/layout.js)).
- **Piral** composes in the browser: an app "extended at runtime with decoupled modules called pilets" ([README](https://github.com/smapiot/piral/blob/daf55bbcf7a5f926ae164c201b9a0b15b9ea7332/README.md)). Not a streaming composer.

## Lessons for route pieces

> **This section is my analysis.**

**Copy**

1. **Declare variance as named dimensions and normalize before keying.** `Key` and `Netlify-Vary` name the part (this cookie, this language set) and bucket the values. A piece's variance should resolve to a short canonical string at the gateway.
2. **Keep the key and the tags apart.** The key says which stored copy matches a request; tags say what data it was built from. Use `Cache-Tag`, so platform purge works unchanged.
3. **Put the build in the key**, as Workers Cache does by default.
4. **Mark the assembled document `Cache-Control: private` (or give it a correct `Vary`).** It is a composite of several variances, and a cache outside our control must not store it under the URL alone. Send `Clear-Site-Data: "prefetchCache", "prerenderCache"` on login and logout.
5. **One piece decides the status and the head, and it is awaited before the first byte.** Tailor's `primary`. Here that is the innermost page piece, or the plan itself if the router can know a 404 or a redirect without rendering.
6. **A timeout and a fallback per piece, known before the piece is requested.** After the head is sent, the only honest signals are a fallback or a truncated response.
7. **Whole pieces in arrival order** (Tailor's async stream) is the simple merge, and what the `<template>` + `<script>` runtime expects. Interleave chunks only where a piece itself streams `@defer` blocks, each chunk framed with its piece id.
8. **Send a parent before its children, or keep the script that parks an early child.** Declarative `<template for>` cannot park one.
9. **Filter request headers per piece.** A piece that does not vary on the session should not receive the cookie. That is the server-side check of a declared variance.

**Avoid**

1. **Assuming a Durable Object deduplicates renders.** Keep in-flight promises in the object, or let Workers Cache collapse.
2. **A Durable Object as the read path for shared pieces.** One location, one thread, 1,000 requests per second. Use it to coordinate a miss; serve hits from a replicated cache.
3. **`concatenateStreams`-style merging**, where one slow piece blocks all later ones.
4. **`tee()` to store and send at once.** A slow client makes the stored branch buffer in a 128 MB isolate. Under lesson 7 a piece is whole before it is written, so store that.
5. **Service bindings for CPU parallelism.** They run "on the same thread" by default.
6. **The Free plan for fan-out.** 10 ms CPU and 50 subrequests per request.

**Sketch: gateway Worker and one Durable Object per piece key**

```text
browser ── GET /en/movies/550 ─▶ Gateway Worker (default entrypoint, not cached)
  1 match the route chain: root > layout > page
  2 variance per piece -> key      root   : locale            root|b42|en
                                   layout : locale, signedIn  layout|b42|en|anon
                                   page   : locale, id        page|b42|en|550
  3 look up all keys at once (replicated cache)
  4 await the primary piece's head: status, title
  5 write the head and the stored pieces, parents first
  6 for each miss, in parallel:
        stub = PIECE.get(PIECE.idFromName(key))
        stream = await stub.render(planForPiece)     // RPC, returns a ReadableStream
  7 one writer; as each piece completes, held until its parent is written:
        <template data-piece="layout">…</template><script>$p("layout")</script>
  8 close; ctx.waitUntil(store what was rendered)

PieceObject (one per key)
  inflight: Promise | undefined     // single-flight, in memory only
  render(): reuse inflight, else render in this isolate,
            store in SQLite (8 MB per value), return the stream
```

Limits that would bite, in order:

- **A billed request per piece.** Each `stub.render()` is a Durable Object request on top of the Worker's: three pieces on a full miss is four billed requests.
- **Location.** The object for `root|b42|en` lives where its first request came from. Every miss elsewhere crosses the network to it, and every hit too if the object is also the store.
- **32 Worker invocations per request** if pieces are Workers behind service bindings, and six connections waiting for headers for plain `fetch()` fan-out.
- **`waitUntil` has 30 seconds** after the response, shared by all stores.
- **Hibernation after 10 seconds idle** drops in-memory pieces; eviction after 70 to 140 seconds drops the isolate, so the Angular app boots again in that object.
- **Free plan**: whether each object gets its own 10 ms of CPU is not stated on the pages read.

**The alternative to measure first**: each piece as a named `WorkerEntrypoint` with Workers Cache enabled, called from the gateway through `ctx.exports` with the piece's variance in `ctx.props` (or the whole key in `cf.cacheKey`). That gives tiered storage, per-key collapsing with stream joining, `stale-while-revalidate`, tags and `invalidate()` with no storage code; the gateway only merges. Open points: each piece must be a complete `fetch()` response; entries cannot be pre-warmed; the size limit is the Free plan's for now; and it caches pieces but, as far as the docs say, does not spread rendering over isolates.

## Sources

**IETF and W3C**

- [RFC 9110 §12.5.5](https://www.rfc-editor.org/rfc/rfc9110.html#name-vary): definition and limits of Vary.
- [RFC 9111 §4.1](https://www.rfc-editor.org/rfc/rfc9111.html#name-calculating-cache-keys-with): cache key calculation, matching rules.
- [draft-ietf-httpbis-key](https://datatracker.ietf.org/doc/draft-ietf-httpbis-key/), [text of -01](https://www.ietf.org/archive/id/draft-ietf-httpbis-key-01.txt): status and syntax of `Key`.
- [draft-ietf-httpbis-variants](https://datatracker.ietf.org/doc/draft-ietf-httpbis-variants/), [text of -06](https://www.ietf.org/archive/id/draft-ietf-httpbis-variants-06.txt): status and purpose of `Variants`.
- [draft-ietf-httpbis-no-vary-search](https://datatracker.ietf.org/doc/draft-ietf-httpbis-no-vary-search/), [text of -11](https://www.ietf.org/archive/id/draft-ietf-httpbis-no-vary-search-11.txt): status and examples.
- [RFC 9842](https://www.rfc-editor.org/rfc/rfc9842.html): `Available-Dictionary` uses Vary.
- [RFC 5861](https://www.rfc-editor.org/rfc/rfc5861.html): `stale-while-revalidate`, `stale-if-error`.
- [RFC 9213](https://www.rfc-editor.org/rfc/rfc9213.html): targeted cache control, `CDN-Cache-Control`.
- [RFC 9875](https://www.rfc-editor.org/rfc/rfc9875.html): `Cache-Groups`, `Cache-Group-Invalidation`.
- [ESI Language Specification 1.0](https://www.w3.org/TR/esi-lang/): model, `alt`, `onerror`, protocol notes.
- [Edge Architecture Specification](https://www.w3.org/TR/edge-arch/): `Surrogate-Control`.

**Cloudflare**

- Workers: [limits](https://developers.cloudflare.com/workers/platform/limits/), [pricing](https://developers.cloudflare.com/workers/platform/pricing/), [service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/), [RPC](https://developers.cloudflare.com/workers/runtime-apis/rpc/), [context](https://developers.cloudflare.com/workers/runtime-apis/context/), [Request `cf`](https://developers.cloudflare.com/workers/runtime-apis/request/), [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/), [how the cache works](https://developers.cloudflare.com/workers/reference/how-the-cache-works/), [HTMLRewriter](https://developers.cloudflare.com/workers/runtime-apis/html-rewriter/), [TransformStream](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/), [placement](https://developers.cloudflare.com/workers/configuration/placement/).
- Workers Cache: [overview](https://developers.cloudflare.com/workers/cache/), [cache keys](https://developers.cloudflare.com/workers/cache/cache-keys/), [configuration](https://developers.cloudflare.com/workers/cache/configuration/), [limitations](https://developers.cloudflare.com/workers/cache/limitations/), [changelog 2026-09-29](https://developers.cloudflare.com/changelog/post/2026-09-29-workers-cache-invalidate/).
- Durable Objects: [concepts](https://developers.cloudflare.com/durable-objects/concepts/what-are-durable-objects/), [lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/), [rules](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/), [limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [data location](https://developers.cloudflare.com/durable-objects/reference/data-location/), [in-memory state](https://developers.cloudflare.com/durable-objects/reference/in-memory-state/).
- KV: [how KV works](https://developers.cloudflare.com/kv/concepts/how-kv-works/), [limits](https://developers.cloudflare.com/kv/platform/limits/).
- Zone cache: [Vary](https://developers.cloudflare.com/cache/concepts/vary/), [changelog 2026-07-02](https://developers.cloudflare.com/changelog/post/2026-07-02-vary-for-cache-rules/), [cache keys](https://developers.cloudflare.com/cache/how-to/cache-keys/), [cache rules settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/), [Cache-Control](https://developers.cloudflare.com/cache/concepts/cache-control/), [CDN-Cache-Control](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/), [purge by tags](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-tags/), [purge availability](https://developers.cloudflare.com/cache/how-to/purge-cache/).
- [Workers for Platforms](https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/how-workers-for-platforms-works/): dispatch namespaces.
- Blog: [Durable Objects: Easy, Fast, Correct](https://blog.cloudflare.com/durable-objects-easy-fast-correct-choose-three/) (gates), [Cloudflare Workers and micro-frontends](https://blog.cloudflare.com/better-micro-frontends/), [Incremental adoption of micro-frontends](https://blog.cloudflare.com/fragment-piercing/), [JavaScript-native RPC](https://blog.cloudflare.com/javascript-native-rpc/) (promise pipelining, 2024-04-05).
- `cloudflare/workers-web-experiments` at [303d7ac](https://github.com/cloudflare/workers-web-experiments/tree/303d7ac7e90fc645f46c40389ffadb73bc366e4c): `piercing-gateway.ts`, `stream-utilities.ts`, `fragmentHelpers.tsx`.

**Other platforms**

- Fastly: [esi statement](https://www.fastly.com/documentation/reference/vcl/statements/esi/), [vcl_hash](https://www.fastly.com/documentation/reference/vcl/subroutines/hash/), [cache interfaces](https://www.fastly.com/documentation/guides/concepts/edge-state/cache/), [request collapsing](https://www.fastly.com/documentation/guides/concepts/edge-state/cache/request-collapsing/), [fastly/esi README](https://github.com/fastly/esi).
- Varnish: [ESI](https://www.varnish.org/docs/users-guide/esi/), [Parallel ESI](https://docs.varnish-software.com/varnish-enterprise/features/pesi/).
- nginx: [ngx_http_ssi_module](https://nginx.org/en/docs/http/ngx_http_ssi_module.html).
- Netlify: [caching overview](https://docs.netlify.com/build/caching/caching-overview/).
- Vercel: [Partial Prerendering](https://vercel.com/docs/partial-prerendering), [CDN cache](https://vercel.com/docs/caching/cdn-cache), [Fluid compute](https://vercel.com/docs/fluid-compute).
- Deno Deploy: [caching](https://docs.deno.com/deploy/reference/caching/).
- AWS: [cache key policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/controlling-the-cache-key.html), [Lambda response streaming](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html), [choosing edge functions](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/edge-functions-choosing.html).

**Browser**

- [Patching explainer](https://github.com/WICG/declarative-partial-updates/blob/main/patching-explainer.md) (last changed 2026-12-14), [Chrome docs](https://developer.chrome.com/docs/web-platform/declarative-partial-updates), [WebKit position #628](https://github.com/WebKit/standards-positions/issues/628), [Mozilla position #1369](https://github.com/mozilla/standards-positions/issues/1369).
- [Streaming HTML out of order without JavaScript](https://lamplightdev.com/blog/2024/01/10/streaming-html-out-of-order-without-javascript/), [web.dev: Declarative Shadow DOM](https://web.dev/articles/declarative-shadow-dom).
- [Google: JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [Chrome: prerender pages](https://developer.chrome.com/docs/web-platform/prerender-pages).
- [Workbox: faster multipage applications with streams](https://developer.chrome.com/docs/workbox/faster-multipage-applications-with-streams), [web.dev: navigation preload](https://web.dev/blog/navigation-preload), [Service Worker Static Routing API](https://developer.chrome.com/blog/service-worker-static-routing).

**Composition servers**

- `zalando/tailor` at [985a8e4](https://github.com/zalando/tailor/tree/985a8e4856989d536c035b11d0a91029fc48dff8): `README.md`, `lib/request-handler.js`, `lib/fragment.js`, `lib/streams/async-stream.js`.
- `podium-lib/client` at [852f785](https://github.com/podium-lib/client/tree/852f785195547abe0cc84455ab85a15338a8d0b0) and `podium-lib/layout` at [16a235c](https://github.com/podium-lib/layout/tree/16a235c4702d922fe59a5e40235941f5c5a38bb8).
- `smapiot/piral` at [daf55bb](https://github.com/smapiot/piral/tree/daf55bbcf7a5f926ae164c201b9a0b15b9ea7332): `README.md`.

## Not verified / open

- **Workers Cache**: launch date and plan availability (the overview page was modified 2026-11-28; the only dated entry found is the `invalidate()` changelog of 2026-09-29). Whether a loopback call through `ctx.exports` to a cached entrypoint runs in another isolate. The numeric Free plan size limit. Nothing was run.
- **CPU budget per piece**: whether each Durable Object or service-binding callee gets its own CPU limit (10 ms on Free) or shares the caller's. The pages say objects "have the same per invocation CPU limits as any Workers do" and that binding calls are billed as the sum; neither says how the limit is enforced across a fan-out.
- **Parallel CPU**: whether N Durable Objects called from one request run on different threads or machines. Inferred likely for objects in different locations; not documented on the pages read and not measured.
- **Durable Object cold start** with a large bundle: no number found.
- **Arrival-order interleaving**: no Cloudflare example or blog post was found that merges N streams by arrival. Absence in the two repositories read is confirmed; absence elsewhere is not.
- **Akamai ESI**: the Akamai docs page is rendered by script and could not be read. Akamai's directive set is known here only through the Fastly crate's "subset of Akamai ESI 5.0".
- **`cloudflare/cloudflare-esi`**: the README URL tried returned 404; the repository may exist under another branch name.
- **Fastly `Surrogate-Key`**: the purging page did not yield readable text; the header name is from memory, not a quote.
- **Output order for parallel ESI (Varnish Enterprise) and nginx SSI**: stated as document order by inference, not from a quote.
- **Declarative shadow DOM limits** in B4 are derived from slotting rules, not tested with Angular hydration.
- **Social-card scrapers** (Facebook, X, Slack, LinkedIn) not executing JavaScript: no primary source was fetched. Treat a late `<title>` or `og:` tag as invisible to them until checked.
- **Firefox**: the README records `<template for>` in Nightly on 2026-12-11; not rechecked. Chrome's docs page (2026-09-08) is older than that and still lists Chrome only.
- **Vercel PPR on the wire**: how the shell and the function output are joined (one connection, who closes the document) is not described on the page.
- **single-spa layout server rendering**: the docs file could not be fetched; not covered.
- **Speculation Rules and cookies**: that a same-origin prerender carries the user's cookies is stated from the platform model; the Chrome page quoted covers only cross-origin restrictions and cancellation.
