import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { CaseIntro, Counter, DataPart } from './parts';

/**
 * One item, by the parameter in its URL. It follows the parameter, since the
 * router keeps a page when only that changes: unless the route says
 * `pagePerUrl()`, as the server's does.
 */
@Component({
  selector: 'demo-item-page',
  imports: [CaseIntro, Counter, DataPart, RouterLink, RouterLinkActive],
  template: `
    <demo-case-intro />
    <demo-counter />
    <nav class="choice" aria-label="Items">
      @for (other of ['1', '2', '3']; track other) {
        <a
          class="pb-btn pb-btn-ghost"
          [routerLink]="['..', other]"
          routerLinkActive
          ariaCurrentWhenActive="page"
          >Item {{ other }}</a
        >
      }
    </nav>
    <demo-data [name]="'Item ' + id()" [item]="id()" />
  `,
})
export class ItemPage {
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  protected readonly id = computed(() => this.params().get('id') ?? '1');
}
