import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { PlatformRouterOutlet } from '@push-based/ngstream-platform-router';
import { CaseIntro, Counter, DataPart } from './parts';

/**
 * A page with an outlet of its own. The links to its inner pages say
 * `scroll="manual"`: this page stays, and so does the visitor's place on it.
 */
@Component({
  selector: 'demo-nested',
  imports: [CaseIntro, Counter, PlatformRouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <demo-case-intro />
    <section class="part" aria-labelledby="stays">
      <h2 id="stays" class="text-section-title">This part stays</h2>
      <p>The count is kept while the inner page changes.</p>
      <demo-counter />
      <nav class="choice" aria-label="Inner pages">
        @for (inner of ['one', 'two']; track inner) {
          <a
            class="pb-btn pb-btn-ghost"
            [routerLink]="inner"
            scroll="manual"
            routerLinkActive
            ariaCurrentWhenActive="page"
            >Inner page {{ inner }}</a
          >
        }
      </nav>
    </section>
    <div class="inner"><platform-router-outlet /></div>
  `,
})
export class NestedPage {}

@Component({
  selector: 'demo-inner',
  imports: [DataPart],
  template: `<demo-data [name]="name" />`,
})
export class InnerPage {
  protected readonly name: string = inject(ActivatedRoute).snapshot.data['name'];
}
