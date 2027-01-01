import { TitleCasePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SpeculateLink } from '@push-based/ngstream-platform-router';
import { DATA_URL, type Data } from '../api';
import { BOTH, type By, type Case, urlOf } from '../cases';

/** The top of a case's page: what it is, and the links to open it either way. */
@Component({
  selector: 'demo-case-intro',
  imports: [RouterLink, SpeculateLink, TitleCasePipe],
  host: { style: 'display: contents' },
  template: `
    <header class="intro">
      <p class="text-subtitle eyebrow">{{ by }} navigation</p>
      <h1 class="text-hero-title">{{ shown.name }}</h1>
      <p class="text-lead">{{ shown.waits[by] }}</p>
      <nav class="choice" aria-label="Open this page with">
        @for (other of both; track other) {
          <a
            class="pb-btn pb-btn-ghost"
            [routerLink]="urlOf(shown, other)"
            [speculate]="shown.ahead ? '' : 'never'"
            [attr.aria-current]="other === by ? 'page' : null"
            >{{ other | titlecase }}</a
          >
        }
      </nav>
    </header>
  `,
})
export class CaseIntro {
  private readonly data = inject(ActivatedRoute).snapshot.data;
  protected readonly shown = this.data['case'] as Case;
  protected readonly by = this.data['by'] as By;
  protected readonly both = BOTH;
  protected readonly urlOf = urlOf;
}

/** A button that counts: the page is live, and the count is gone when the page is a new one. */
@Component({
  selector: 'demo-counter',
  host: { style: 'display: contents' },
  template: `
    <div class="part-head">
      <button type="button" class="pb-btn pb-btn-primary" (click)="count.set(count() + 1)">
        Count a click
      </button>
      <span>{{ count() }} counted</span>
    </div>
  `,
})
export class Counter {
  protected readonly count = signal(0);
}

/** The data, and who loaded it. */
@Component({
  selector: 'demo-items',
  host: { style: 'display: contents' },
  template: `
    <div class="part-head">
      <h2 class="text-section-title">{{ name() }}</h2>
      <span [class]="'tag tag--' + data().loadedBy">loaded by the {{ data().loadedBy }}</span>
    </div>
    <ul class="cards">
      @for (item of data().items; track item) {
        <li class="box">
          <p>{{ item }}</p>
        </li>
      }
    </ul>
  `,
})
export class Items {
  readonly name = input('Data');
  readonly data = input.required<Data>();
}

/** The place of the data until it is there, as tall as `Items`. */
@Component({
  selector: 'demo-items-skeleton',
  host: { style: 'display: contents' },
  template: `
    <div class="part-head sweep" aria-hidden="true"><span class="bone bone--title"></span></div>
    <ul class="cards" aria-hidden="true">
      @for (bone of [1, 2, 3]; track bone) {
        <li class="box sweep"><span class="bone bone--line"></span></li>
      }
    </ul>
    <p class="sr-only" role="status">The data is on its way.</p>
  `,
})
export class ItemsSkeleton {}

/** What a page gets from the API, and its skeleton until then. */
@Component({
  selector: 'demo-data',
  imports: [Items, ItemsSkeleton],
  host: { style: 'display: contents' },
  template: `
    <section class="part" [attr.aria-label]="name()">
      @if (data.hasValue()) {
        <demo-items [name]="name()" [data]="data.value()" />
      } @else if (data.error()) {
        <p role="alert">The data did not load.</p>
      } @else {
        <demo-items-skeleton />
      }
    </section>
  `,
})
export class DataPart {
  readonly name = input('Data');
  /** Which item's data. Without it, the data is the same on every page. */
  readonly item = input<string>();
  protected readonly data = httpResource<Data>(() => {
    const item = this.item();
    return item === undefined ? DATA_URL : `${DATA_URL}?item=${encodeURIComponent(item)}`;
  });
}
