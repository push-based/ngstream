import { Component, input } from '@angular/core';

/**
 * A movie or person page while it loads: the back button, the hero with its
 * poster, title and actions, and the text below, as bones in the places the
 * real ones take.
 *
 * It needs nothing about the movie or the person, so it is the same markup for
 * every one of them.
 */
@Component({
  selector: 'ui-detail-skeleton',
  template: `
    <div aria-hidden="true">
      <span class="back"></span>
      <div class="hero" [class.hero--photo]="kind() === 'movie'">
        <span class="poster"></span>
        <div class="heading">
          <span class="title"></span>
          @if (kind() === 'movie') {
            <span class="tagline"></span>
          }
          <span class="meta"></span>
        </div>
        <div class="extra">
          @if (kind() === 'movie') {
            <div class="chips">
              <span></span>
              <span></span>
              <span></span>
            </div>
          }
          <div class="actions">
            <span></span>
            @if (kind() === 'movie') {
              <span></span>
              <span></span>
            }
          </div>
        </div>
      </div>
      <div class="section">
        <div class="section-title"><span></span></div>
        <div class="lines">
          <span class="line"></span>
          <span class="line"></span>
          <span class="line"></span>
          <span class="line line--short"></span>
        </div>
      </div>
    </div>
    <span class="sr-only">Loading</span>
  `,
  styleUrl: './detail-skeleton.component.scss',
  host: { role: 'status' },
})
export class DetailSkeletonComponent {
  /** A movie page has a photo behind the hero and genres; a person page has not. */
  readonly kind = input<'movie' | 'person'>('movie');
}
