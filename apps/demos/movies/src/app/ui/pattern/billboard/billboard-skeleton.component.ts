import { Component } from '@angular/core';

/** The billboard while the list loads: its panel, with bones where the copy goes. */
@Component({
  selector: 'ui-billboard-skeleton',
  template: `
    <div class="copy" aria-hidden="true">
      <span class="kicker"></span>
      <span class="title"></span>
      <span class="meta"></span>
      <span class="line"></span>
      <span class="line line--short"></span>
      <span class="cta"></span>
    </div>
    <span class="sr-only">Loading</span>
  `,
  styleUrl: './billboard-skeleton.component.scss',
  host: { role: 'status' },
})
export class BillboardSkeletonComponent {}
