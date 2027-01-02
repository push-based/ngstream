import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { Data } from '../api';
import { CaseIntro, Counter, Items } from './parts';

/**
 * Its route has a `resolve`: the router shows the page once that has the data,
 * so there is no skeleton here. When the server renders the page, the answer
 * comes with its HTML, and the `resolve` in the browser gets that one.
 */
@Component({
  selector: 'demo-waits',
  imports: [CaseIntro, Counter, Items],
  template: `
    <demo-case-intro />
    <demo-counter />
    <section class="part" aria-label="Data">
      <demo-items [data]="data" />
    </section>
  `,
})
export class WaitsPage {
  protected readonly data: Data = inject(ActivatedRoute).snapshot.data['loaded'];
}
