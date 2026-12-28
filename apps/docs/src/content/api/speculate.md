```ts
import { speculate } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
function speculate(choice: SpeculateChoice): Record<symbol, SpeculateChoice>;

type SpeculateChoice = SpeculateWhen | SpeculateParts;

type SpeculateWhen = 'visible' | 'hover' | 'never';

interface SpeculateParts {
  skeleton?: SpeculateWhen;
  content?: SpeculateWhen;
  maxAge?: number;
}
```

It says in a route's `data` when the links that lead to the route have their
page fetched ahead of the click. Only links with
[`speculate`](speculate-link.md) take part.

## Parameters

| Parameter | Type                              | Description                                                       |
| --------- | --------------------------------- | ----------------------------------------------------------------- |
| `choice`  | `SpeculateWhen \| SpeculateParts` | One moment for both halves of the page, or one for each. Required |

A moment is one of:

| Value       | The page is fetched                                             |
| ----------- | --------------------------------------------------------------- |
| `'visible'` | When the link has been in view for a moment                     |
| `'hover'`   | When the pointer reaches the link, or the keyboard's focus does |
| `'never'`   | Not before the click                                            |

And for each half:

| Property   | Type            | Default     | Description                                                                 |
| ---------- | --------------- | ----------- | --------------------------------------------------------------------------- |
| `skeleton` | `SpeculateWhen` | `'visible'` | When the [route's skeleton](route-skeleton.md) is fetched. Once for a route |
| `content`  | `SpeculateWhen` | `'visible'` | When the page for the link's URL is rendered. Once for each URL             |
| `maxAge`   | `number`        | `30`        | For how many seconds a page that was fetched ahead may be shown for a click |

## Returns

An object for a route's `data`, with the choice under a symbol.

## Usage

### Fetch a route's pages on hover

The skeleton when a link comes into view, which is one small request for the
route. The page itself when the pointer reaches a link:

```ts title="src/app/app.routes.ts"
{
  path: 'trail/:id',
  component: TrailPage,
  resources: trailResources,
  data: { ...routeSkeleton(), ...speculate({ content: 'hover' }) },
}
```

```html
<a [routerLink]="['/trail', trail.id]" speculate>{{ trail.name }}</a>
```

### Keep a page for a shorter time

```ts
data: { ...routeSkeleton(), ...speculate({ maxAge: 5 }) }
```

A page with prices or stock, say. After five seconds a click fetches it anew,
into the skeleton, which the visitor sees at once.

### Say it for the app

[`providePlatformRouter()`](provide-platform-router.md) takes the same choice,
for every link whose route says nothing:

```ts
providePlatformRouter({ speculate: 'hover' });
```

## Who is asked

For each half, the first that has an answer:

1. the link: `speculate="hover"`, `[speculate]="{ content: 'never' }"`;
2. the route the link leads to, then its parents;
3. the app: `providePlatformRouter({ speculate })`;
4. `'visible'`.

So a route can say `{ content: 'hover' }` and leave the skeleton to the app.

## Good to know

- **A route without a skeleton has one half.** `content` then decides when its
  whole fragment is fetched, and `skeleton` is not used.
- **`'hover'` includes what is due at `'visible'`.** A link that is pointed at
  before it was seen long enough has both fetched then.
- **`'hover'` is `'visible'` where nothing can hover.** On a phone or a tablet
  a link that says `'hover'` is fetched for when it is in view.
  [`speculateWithoutHover: 'never'`](provide-platform-router.md) leaves it at
  the click instead.
- **`maxAge: 0` keeps nothing.** The content is fetched with every click.

## See also

- [Choose when a page is fetched](../platform-router/fetch-ahead.md#choose-when-a-page-is-fetched)
- [`SpeculateLink`](speculate-link.md), [`routeSkeleton()`](route-skeleton.md)
