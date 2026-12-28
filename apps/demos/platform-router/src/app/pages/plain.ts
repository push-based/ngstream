import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { SpeculateLink } from '@push-based/ngstream-platform-router';

/**
 * A page with pages inside it whose outlet is Angular's own. Nothing links
 * here: it is what an application looks like that has `<platform-router-outlet />`
 * at its root only. A click between its inner pages keeps this component, and
 * the browser renders the inner page, as it did before the platform router
 * knew of outlets below the root. The tests go here to see that it still does.
 */
@Component({
  selector: 'demo-plain',
  imports: [RouterLink, RouterOutlet, SpeculateLink],
  template: `
    <header class="intro">
      <p class="text-subtitle eyebrow">A page with Angular's own outlet in it</p>
      <h1 class="text-hero-title">A plain outlet</h1>
      <p class="text-lead">
        The two pages below go in a <code>&lt;router-outlet /&gt;</code>. The server is not asked
        for them: the browser renders what goes in an outlet of Angular's own.
      </p>
    </header>
    <nav class="choice" aria-label="In this page">
      <a class="pb-btn pb-btn-ghost" routerLink="./" speculate>First</a>
      <a class="pb-btn pb-btn-ghost" routerLink="second" speculate>Second</a>
    </nav>
    <router-outlet />
  `,
})
export class PlainPage {}

@Component({
  selector: 'demo-plain-first',
  host: { class: 'part' },
  template: `<h2 class="text-section-title">The first inner page</h2>`,
})
export class PlainFirst {}

@Component({
  selector: 'demo-plain-second',
  host: { class: 'part' },
  template: `<h2 class="text-section-title">The second inner page</h2>`,
})
export class PlainSecond {}
