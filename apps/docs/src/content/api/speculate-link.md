```ts
import { SpeculateLink } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
@Directive({ selector: '[routerLink][speculate]' })
class SpeculateLink {
  readonly speculate: InputSignal<SpeculateChoice | '' | null | undefined>;
}
```

It has the page a link leads to fetched ahead of the click. It goes on a
`routerLink`, which stays what it was.

## Inputs

| Input                                     | Type                                                                          | Description |
| ----------------------------------------- | ----------------------------------------------------------------------------- | ----------- |
| `speculate`                               | [`SpeculateChoice`](speculate.md) `\| '' \| null \| undefined`                | When        | What happens |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| The link has been in view for 120 ms      | What is due at `'visible'` is fetched. A tenth of the link in view is in view |
| The pointer reaches it, or the focus does | What is due at `'hover'` is fetched, and what was due at `'visible'`          |
| The pointer leaves it, or the focus does  | What the pointer asked for is given up, if it has not arrived                 |
| It leaves the view, or is removed         | A page that is still on its way, and that no other link wants, is given up    |
| It is clicked                             | The router navigates. The platform router takes what is there for the URL     |

The images the page preloads follow it: 80 ms after the pointer reaches the
link, or when it is pressed, which a finger does about 100 ms before the click.
[`images`](speculate.md) says otherwise.

A touch does not count as the pointer reaching a link: it comes with the click,
or with a scroll. Where nothing can hover, as on a phone, what is due at
`'hover'` is fetched when the link has been in view, unless the app says
[`speculateWithoutHover: 'never'`](provide-platform-router.md).

One `IntersectionObserver` serves every link in the app.

## Good to know

- **Do not forget the import.** Without it `speculate` is an attribute that does
  nothing, and the template still compiles.
- **Nothing is fetched for a visitor who asked for less data**, with Save-Data, or
  on a 2G connection, and nothing on the server.
- **The page is fetched with a `GET`.** Do not mark a link whose page changes
  something when it is rendered.
- **Two links to one URL share one page.** It is given up when neither wants it.
- **A link to the route that is on the screen fetches nothing**, since the router
  keeps that page and the browser renders it. It is asked again after the next
  navigation, so a link in a menu fetches its page once the visitor is elsewhere.
- **A link whose `routerLink` changes while it is in view** keeps what it asked
  for with the old one.
- **It works next to [`renderOn`](render-on-link.md)**, but a link that says
  `renderOn="browser"` has no use for a fetched page: leave `speculate` off it.

## See also

- [Fetch pages ahead](../platform-router/fetch-ahead.md)
- [`SPECULATION`](speculation.md), which the directive calls
