import { NgTemplateOutlet } from '@angular/common';
import { Component, booleanAttribute, input } from '@angular/core';
import type { SketchPart } from './page-sketch';

/**
 * A page drawn as its route levels, one inside the other: the shell, the
 * layout in the shell's outlet, the page in the layout's. The first piece is
 * the outermost. A level that is not there yet is still a piece here, in the
 * `loading` state, so the hole it leaves is in the picture.
 *
 * Used by the route pieces figures. `PageSketch` draws the parts of one page
 * from top to bottom instead.
 */
@Component({
  selector: 'docs-piece-sketch',
  template: `
    <div class="mock" [class.mock--stacked]="stacked()">
      @if (pieces().length === 0) {
        <p class="mock-empty">Blank page</p>
      } @else {
        <ng-container [ngTemplateOutlet]="level" [ngTemplateOutletContext]="{ $implicit: 0 }" />
      }
    </div>

    <ng-template #level let-index>
      @if (pieces()[index]; as piece) {
        <div class="mock-part" [class]="'mock-part mock-part--' + piece.state">
          <span class="mock-label">{{ piece.label }}</span>
          <span class="mock-state">{{ piece.says }}</span>
          @if (index === pieces().length - 1) {
            <span class="mock-bars" aria-hidden="true"></span>
          } @else {
            <div class="inside">
              <ng-container
                [ngTemplateOutlet]="level"
                [ngTemplateOutletContext]="{ $implicit: index + 1 }"
              />
            </div>
          }
        </div>
      }
    </ng-template>
  `,
  styleUrl: './piece-sketch.css',
  imports: [NgTemplateOutlet],
})
export class PieceSketch {
  /** From the outermost level inwards. */
  readonly pieces = input.required<readonly SketchPart[]>();
  /**
   * A level's state on a line of its own, whatever its length. For a drawing
   * that moves: a state that gets longer then changes no height.
   */
  readonly stacked = input(false, { transform: booleanAttribute });
}
