```ts
import {
  FRAGMENT_PARTS_LOADER,
  type FragmentPartsLoader,
  fetchFragmentParts,
} from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
const FRAGMENT_PARTS_LOADER: InjectionToken<FragmentPartsLoader>;

interface FragmentPartsLoader {
  skeleton(
    url: string,
    key: string,
    signal?: AbortSignal,
    level?: number,
  ): Promise<FragmentPayload | null>;
  content(
    url: string,
    signal?: AbortSignal,
    request?: FragmentRequest,
    level?: number,
  ): Promise<FragmentContent | null>;
}

const fetchFragmentParts: FragmentPartsLoader; // the default
```

It is how the two halves of a fragment are fetched, for a route with
[`routeSkeleton()`](route-skeleton.md). [`FRAGMENT_LOADER`](fragment-loader.md)
fetches a fragment as one. An app needs neither: provide one where your
fragments do not come from `/_fragment` on your own origin.

## Methods

### `skeleton()`

| Parameter | Type          | Description                                                                                 |
| --------- | ------------- | ------------------------------------------------------------------------------------------- |
| `url`     | `string`      | A URL that leads to the route: the page's path and query                                    |
| `key`     | `string`      | The skeleton the browser expects, by name: `/trail/:id`. An answer for another is not used  |
| `signal`  | `AbortSignal` | Aborts the request                                                                          |
| `level`   | `number`      | The [route level](../platform-router/nested-routes.md) it is of, when not the root outlet's |

It resolves with the skeleton, or with `null` when the server has none.

### `content()`

| Parameter | Type              | Description                                                                       |
| --------- | ----------------- | --------------------------------------------------------------------------------- |
| `url`     | `string`          | The page's path and query                                                         |
| `signal`  | `AbortSignal`     | Aborts when the page is given up: the link left the view, or the visitor moved on |
| `request` | `FragmentRequest` | What goes to the server with it, as for [`FRAGMENT_LOADER`](fragment-loader.md)   |
| `level`   | `number`          | The route level it is for, when not the root outlet's                             |

It resolves with what the server says first: the URL its router ended up on,
the `mark` of the skeleton the parts were rendered after, and the requests it is
making. The parts are its `chunks`, read as they arrive. `null` when the server
has no content for the URL.

## Usage

### Turn skeletons off

A loader whose functions resolve with `null` has every page fetched as one
fragment:

```ts title="src/app/app.config.ts"
{
  provide: FRAGMENT_PARTS_LOADER,
  useValue: {
    skeleton: async () => null,
    content: async () => null,
  } satisfies FragmentPartsLoader,
}
```

### Send the requests another way

Go through `fetchFragmentParts` and change what you need, as with
`fetchFragment`:

```ts
{
  provide: FRAGMENT_PARTS_LOADER,
  useFactory: (): FragmentPartsLoader => {
    const settings = inject(Settings);
    return {
      skeleton: (url, key, signal) =>
        settings.useLessData() ? Promise.resolve(null) : fetchFragmentParts.skeleton(url, key, signal),
      content: (url, signal, request) =>
        settings.useLessData() ? Promise.resolve(null) : fetchFragmentParts.content(url, signal, request),
    };
  },
}
```

## Good to know

- **Provide it where you provide `FRAGMENT_LOADER`**, so that all three requests
  go the same way.
- **It is not used with [`fetchFragmentFromPage`](fetch-fragment-from-page.md).**
  A prerendered page has no halves. Turn skeletons off there, as above, or leave
  `routeSkeleton()` off the routes.
- **The content can be read once.** The platform router keeps what it read, and
  hands a copy to each navigation.

## See also

- [The wire format](../reference/platform-router.md#the-wire-format), for
  `FragmentPayload` and `FragmentContent`
- [Fetch pages ahead](../platform-router/fetch-ahead.md#see-what-happened), for the
  two requests on the wire
