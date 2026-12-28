import { Component } from '@angular/core';
import type { SketchPart } from './page-sketch';
import { PieceSketch } from './piece-sketch';

interface Moment {
  name: string;
  text: string;
  pieces: readonly SketchPart[];
}

interface Lane {
  name: string;
  moments: readonly Moment[];
}

const SHELL: SketchPart = { label: 'Shell', state: 'plain', says: 'stays' };
const ACCOUNT: SketchPart = { label: 'Account', state: 'plain', says: 'stays' };

/**
 * Two clicks from the page of order 7, as route pieces: the browser asks for
 * the levels that change and keeps the ones around them. A storyboard, like
 * `navigation`, with the page drawn as its levels.
 */
@Component({
  selector: 'docs-piece-click',
  template: `
    @for (lane of lanes; track lane.name) {
      <div class="lane">
        <!-- Not a heading: the figure can sit anywhere in a page's outline. -->
        <p class="lane-name text-card-title">{{ lane.name }}</p>
        <ol class="moments">
          @for (moment of lane.moments; track moment.name) {
            <li class="moment">
              <span class="moment-name">{{ moment.name }}</span>
              <docs-piece-sketch [pieces]="moment.pieces" />
              <span class="moment-text">{{ moment.text }}</span>
            </li>
          }
        </ol>
      </div>
    }
    <p class="note">A drawing of the order things happen in, not of how long they take.</p>
  `,
  styleUrl: './storyboard.css',
  imports: [PieceSketch],
})
export class PieceClick {
  protected readonly lanes: readonly Lane[] = [
    {
      name: 'To another order: one level changes',
      moments: [
        {
          name: '1. Click',
          text: 'Shell and account are the same on the new page. The browser asks for the last level only.',
          pieces: [SHELL, ACCOUNT, { label: 'Order 7', state: 'plain', says: 'leaves' }],
        },
        {
          name: '2. Wait',
          text: 'The navigation has finished and the outlet waits for its piece. Everything around it works.',
          pieces: [SHELL, ACCOUNT, { label: 'Order 8', state: 'loading', says: 'waiting' }],
        },
        {
          name: '3. Done',
          text: 'One piece arrived, from the store or rendered. Angular hydrates it where it is.',
          pieces: [SHELL, ACCOUNT, { label: 'Order 8', state: 'hydrated', says: 'hydrated' }],
        },
      ],
    },
    {
      name: 'To About: two levels leave, one comes',
      moments: [
        {
          name: '1. Click',
          text: 'Only the shell is on both pages. The browser asks for everything inside it.',
          pieces: [
            SHELL,
            { label: 'Account', state: 'plain', says: 'leaves' },
            { label: 'Order 7', state: 'plain', says: 'leaves' },
          ],
        },
        {
          name: '2. Wait',
          text: 'The shell keeps its state. Its outlet waits.',
          pieces: [SHELL, { label: 'About', state: 'loading', says: 'waiting' }],
        },
        {
          name: '3. Done',
          text: 'The About page is the same for everyone, so it is almost always in the store.',
          pieces: [SHELL, { label: 'About', state: 'hydrated', says: 'hydrated' }],
        },
      ],
    },
  ];
}
