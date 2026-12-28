import {
  afterRenderEffect,
  Component,
  ElementRef,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';

/**
 * A long text in a place of one height: so many lines of it, and a "Read more"
 * button under them when there is more.
 *
 * The place is as tall for a text of one line as for one of forty, and the
 * button's row is there whether or not the button is. What follows the text on
 * the page therefore starts at the same height for every text, and does not
 * move when one text takes another's place.
 *
 * Whether there is more is measured, in the browser, since it depends on the
 * width. The server sends no button.
 *
 * The number of lines is the `--clamped-lines` custom property.
 */
@Component({
  selector: 'ui-clamped-text',
  template: `
    <p #shown class="text" [class.text--all]="expanded()" [id]="textId()">{{ text() }}</p>
    <div class="more">
      @if (cut() || expanded()) {
        <button
          type="button"
          class="toggle"
          [attr.aria-controls]="textId()"
          [attr.aria-expanded]="expanded()"
          (click)="expanded.set(!expanded())"
        >
          {{ expanded() ? 'Show less' : 'Read more' }}
        </button>
      }
    </div>
  `,
  styleUrl: './clamped-text.component.scss',
  host: { '(window:resize)': 'resized.set(resized() + 1)' },
})
export class ClampedTextComponent {
  readonly text = input.required<string>();

  /** The paragraph's id, which the button names as what it opens. */
  readonly textId = input.required<string>();

  /** Shut again whenever another text comes. */
  protected readonly expanded = linkedSignal({ source: this.text, computation: () => false });

  /** Whether the lines that are shown are not all of the text. */
  protected readonly cut = signal(false);

  protected readonly resized = signal(0);

  private readonly paragraph = viewChild.required<ElementRef<HTMLElement>>('shown');

  constructor() {
    afterRenderEffect(() => {
      this.text();
      this.resized();
      if (!this.expanded()) {
        const paragraph = this.paragraph().nativeElement;
        this.cut.set(paragraph.scrollHeight > paragraph.clientHeight + 1);
      }
    });
  }
}
