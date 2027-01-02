import { TitleCasePipe } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SpeculateLink } from '@push-based/ngstream-platform-router';
import { BOTH, CASES, urlOf } from '../cases';
import { DELAYS } from '../delays';

@Component({
  selector: 'demo-home',
  imports: [RouterLink, SpeculateLink, TitleCasePipe],
  template: `
    <header class="intro">
      <p class="text-subtitle eyebrow">The platform router for Angular, live</p>
      <h1 class="text-hero-title">Pick a navigation</h1>
      <p class="text-lead">
        Open each page with a browser navigation and with a server navigation, and compare in the
        log what the click waited for. Lazy code takes {{ delays.code }} ms here, and data
        {{ delays.data }} ms.
      </p>
    </header>
    <section class="part" aria-labelledby="cases">
      <h2 id="cases" class="text-section-title">Fourteen cases</h2>
      <ul class="cards">
        @for (one of cases; track one.path) {
          <li class="box">
            <h3 class="text-card-title">{{ one.name }}</h3>
            <p>{{ one.about }}</p>
            <div class="choice">
              @for (by of both; track by) {
                <a
                  class="pb-btn pb-btn-ghost"
                  [routerLink]="urlOf(one, by)"
                  [speculate]="one.ahead ? '' : 'never'"
                  [attr.aria-label]="one.name + ', ' + by"
                  >{{ by | titlecase }}</a
                >
              }
            </div>
          </li>
        }
      </ul>
    </section>
  `,
})
export class Home {
  protected readonly cases = CASES;
  protected readonly both = BOTH;
  protected readonly delays = DELAYS;
  protected readonly urlOf = urlOf;
}
