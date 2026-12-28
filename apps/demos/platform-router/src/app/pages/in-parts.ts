import { httpResource } from '@angular/common/http';
import { Component } from '@angular/core';
import { DATA_URL, type Data } from '../api';
import { CaseIntro, Counter, Items, ItemsSkeleton } from './parts';

/**
 * As `lazy-data.ts`, with the data in a `@defer` block. That is what the
 * server can send later: first the page with the block's placeholder, and the
 * block when its data is there.
 */
@Component({
  selector: 'demo-in-parts',
  imports: [CaseIntro, Counter, Items, ItemsSkeleton],
  template: `
    <demo-case-intro />
    <demo-counter />
    <section class="part" aria-label="Data">
      @defer (when data.hasValue(); hydrate when data.hasValue()) {
        <demo-items [data]="data.value()!" />
      } @placeholder {
        <demo-items-skeleton />
      }
    </section>
  `,
})
export class InPartsPage {
  protected readonly data = httpResource<Data>(() => DATA_URL);
}
