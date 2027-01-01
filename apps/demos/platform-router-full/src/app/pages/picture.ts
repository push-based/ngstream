import { NgOptimizedImage } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SpeculateLink } from '@push-based/ngstream-platform-router';
import { routeResources, type trailResources } from '../trail-resources';
import { TrailSkeleton } from './skeletons';

/**
 * A page with an image that has `priority`, in a block that waits for the
 * page's data. Nothing in the menu links here: the tests go here to see that
 * the image is asked for before the block is in the page.
 */
@Component({
  selector: 'demo-picture',
  imports: [NgOptimizedImage, RouterLink, SpeculateLink, TrailSkeleton],
  template: `
    @defer (on immediate; hydrate when trail.hasValue()) {
      @if (trail.hasValue() ? trail.value() : undefined; as loaded) {
        <header class="intro">
          <p class="text-subtitle eyebrow">An image that comes with the data</p>
          <h1 class="text-hero-title">{{ loaded.trail.name }}</h1>
        </header>
        <img
          [ngSrc]="'favicon.svg?trail=' + loaded.trail.id"
          width="96"
          height="96"
          priority
          alt=""
        />
        <nav class="onward" aria-label="More pictures">
          <a class="pb-btn pb-btn-ghost" [routerLink]="['/picture', loaded.next.id]" speculate>
            Next: {{ loaded.next.name }}
          </a>
        </nav>
      } @else {
        <demo-trail-skeleton />
      }
    } @placeholder {
      <demo-trail-skeleton />
    }
  `,
})
export class PicturePage {
  protected readonly trail = routeResources<typeof trailResources>().trail;
}
