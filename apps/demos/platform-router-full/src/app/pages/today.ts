import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DELAYS } from '../demo-backend';
import { routeResources, type todayResources } from '../trail-resources';

/**
 * A page the router waits for: its route's resource is not `nonBlocking()`, so
 * the page is created with its data, and has no skeleton to show.
 */
@Component({
  selector: 'demo-today',
  imports: [RouterLink],
  template: `
    <header class="intro">
      <p class="text-subtitle eyebrow">A page that waits for its data</p>
      <h1 class="text-hero-title">Open today</h1>
      <p class="text-lead">
        This route's data holds the navigation up: the router shows the page when the answer is
        here, {{ delay }} ms after it asked. On a page load the header and the log around it do not
        wait that long. The server keeps them, and sends them before it has rendered this page.
      </p>
    </header>

    <section class="part" aria-labelledby="today-title">
      @if (today.value(); as list) {
        <div class="part-head">
          <h2 id="today-title" class="text-section-title">The trails today</h2>
          <span [class]="'tag tag--' + list.answeredBy">data from the {{ list.answeredBy }}</span>
        </div>
        <ul class="cards">
          @for (trail of list.trails; track trail.id) {
            <li class="box">
              <h3 class="text-card-title">
                <a [routerLink]="['/trail', trail.id]">{{ trail.name }}</a>
              </h3>
              <p>{{ trail.open ? 'Open' : 'Closed' }} · {{ trail.ground }}</p>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class Today {
  protected readonly today = routeResources<typeof todayResources>().today;
  protected readonly delay = DELAYS.today;
}
