// `@defer` blocks with a `@placeholder`: the server sends the placeholder, and
// the content once the block's `hydrate when` condition is true. Each case is
// a component of its own, because what the server can tell about a condition
// depends on the template it is in. `packages/core/src/angular/hydrate-when.ts`
// says how; `PLACEHOLDER_PAGES` in `run.mjs` says what each case has to do.
import { UpperCasePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, Pipe, type PipeTransform, afterNextRender, input, signal } from '@angular/core';

/** What every block renders once its data is there. */
@Component({
  selector: 'app-reviews',
  template: `
    <ul>
      @for (review of reviews(); track review) {
        <li>{{ review }}</li>
      }
    </ul>
    <button type="button" (click)="thanks.set(thanks() + 1)">Thanks ({{ thanks() }})</button>
  `,
})
export class Reviews {
  readonly reviews = input.required<string[]>();
  protected readonly thanks = signal(0);
}

/** Answered by the fixture's backend after `ms`, with `<name>: first.` in it. */
const api = (name: string, ms: number) =>
  httpResource<string[]>(() => `/api/reviews?name=${name}&ms=${ms}`);

/** The condition is the template's only binding. */
@Component({
  selector: 'case-only',
  imports: [Reviews],
  template: `
    <section id="only">
      @defer (when data.hasValue(); hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading only…</p>
      }
    </section>
  `,
})
export class CaseOnly {
  protected readonly data = api('only', 1000);
}

/** Two blocks, the slow one first, with bindings before, between and after. */
@Component({
  selector: 'case-two',
  imports: [Reviews],
  template: `
    <h2>{{ title() }}</h2>
    <section id="slow">
      @defer (when slow.hasValue(); hydrate when slow.hasValue()) {
        <app-reviews [reviews]="slow.value()!" />
      } @placeholder {
        <p class="placeholder">Loading slow…</p>
      }
    </section>
    <p [attr.data-between]="title()">between</p>
    <section id="fast">
      @defer (when fast.hasValue(); hydrate when fast.hasValue()) {
        <app-reviews [reviews]="fast.value()!" />
      } @placeholder {
        <p class="placeholder">Loading fast…</p>
      }
    </section>
    <p>{{ title() }} end</p>
  `,
})
export class CaseTwo {
  protected readonly title = signal('Two blocks');
  protected readonly slow = api('slow', 3000);
  protected readonly fast = api('fast', 1500);
}

/** A text binding before, and the condition last. */
@Component({
  selector: 'case-last',
  imports: [Reviews],
  template: `
    <h2>{{ title() }}</h2>
    <section id="last">
      @defer (on immediate; hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading last…</p>
      }
    </section>
  `,
})
export class CaseLast {
  protected readonly title = signal('Condition last');
  protected readonly data = api('last', 1200);
}

/** The block is declared in an embedded view, and its condition is an object, not a boolean. */
@Component({
  selector: 'case-nested',
  imports: [Reviews],
  template: `
    @if (show()) {
      <section id="nested">
        @defer (when data.value(); hydrate when data.value()) {
          <app-reviews [reviews]="data.value()!" />
        } @placeholder {
          <p class="placeholder">Loading nested…</p>
        }
      </section>
      <p>{{ show() }}</p>
    }
  `,
})
export class CaseNested {
  protected readonly show = signal(true);
  protected readonly data = api('nested', 2500);
}

/** The condition is true from the first render: the content belongs in the shell. */
@Component({
  selector: 'case-ready',
  imports: [Reviews],
  template: `
    <section id="ready">
      @defer (when ready(); hydrate when ready()) {
        <app-reviews [reviews]="['ready: first.']" />
      } @placeholder {
        <p class="placeholder">Loading ready…</p>
      }
    </section>
    <p>{{ ready() }}</p>
  `,
})
export class CaseReady {
  protected readonly ready = signal(true);
}

/** A `@loading` as well: the browser must not show it over the content a chunk brought. */
@Component({
  selector: 'case-loading',
  imports: [Reviews],
  template: `
    <section id="loading">
      @defer (when data.hasValue(); hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading loading…</p>
      } @loading {
        <p class="loading">The block's code is loading…</p>
      }
    </section>
  `,
})
export class CaseLoading {
  protected readonly data = api('loading', 1300);
}

/** A component with an input named `class`: a `[class]` binding on it leaves a slot unwritten. */
@Component({ selector: 'styled-box', template: `<span>{{ class() }}</span>` })
export class StyledBox {
  readonly class = input('');
}

/** A `[class]` binding to a `class` input before the block. */
@Component({
  selector: 'case-class-input',
  imports: [Reviews, StyledBox],
  template: `
    <styled-box [class]="tone()" />
    <section id="class-input">
      @defer (when data.hasValue(); hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading class-input…</p>
      }
    </section>
  `,
})
export class CaseClassInput {
  protected readonly tone = signal('');
  protected readonly data = api('class-input', 1100);
}

/** A pure pipe earlier in the template, and the condition its last binding: not readable. */
@Component({
  selector: 'case-pipe',
  imports: [Reviews, UpperCasePipe],
  template: `
    <h2>{{ title() | uppercase }}</h2>
    <section id="pipe">
      @defer (on immediate; hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading pipe…</p>
      }
    </section>
  `,
})
export class CasePipe {
  protected readonly title = signal('pipe before');
  protected readonly data = api('pipe', 2000);
}

/** The same, made by a literal array: one given to a `@for`, which keeps no copy. */
@Component({
  selector: 'case-literal',
  imports: [Reviews],
  template: `
    <ol>
      @for (step of [1, 2]; track step) {
        <li class="step">{{ step }}</li>
      }
    </ol>
    <section id="literal">
      @defer (on immediate; hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading literal…</p>
      }
    </section>
  `,
})
export class CaseLiteral {
  protected readonly data = api('literal', 900);
}

@Pipe({ name: 'present' })
export class PresentPipe implements PipeTransform {
  transform(value: unknown): boolean {
    return value !== undefined && value !== null;
  }
}

/** The condition goes through a pure pipe itself. */
@Component({
  selector: 'case-pipe-condition',
  imports: [Reviews, PresentPipe],
  template: `
    <section id="pipe-condition">
      @defer (when data.value() | present; hydrate when data.value() | present) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading pipe-condition…</p>
      }
    </section>
  `,
})
export class CasePipeCondition {
  protected readonly data = api('pipe-condition', 1400);
}

/** A pipe before, the condition last, and a `@for` over a literal after, which writes a slot behind it. */
@Component({
  selector: 'case-trailing-for',
  imports: [Reviews, UpperCasePipe],
  template: `
    <h2>{{ title() | uppercase }}</h2>
    <section id="trailing-for">
      @defer (on immediate; hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading trailing-for…</p>
      }
    </section>
    <ol>
      @for (step of [1, 2, 3]; track step) {
        <li class="step">step</li>
      }
    </ol>
  `,
})
export class CaseTrailingFor {
  protected readonly title = signal('trailing for');
  protected readonly data = api('trailing-for', 1800);
}

/**
 * A pipe before and two blocks: the quick one can be read, the late one, last,
 * cannot. The quick one's change must not be taken for the late one's.
 */
@Component({
  selector: 'case-two-pipe',
  imports: [Reviews, UpperCasePipe],
  template: `
    <h2>{{ title() | uppercase }}</h2>
    <section id="quick">
      @defer (on immediate; hydrate when quick.hasValue()) {
        <app-reviews [reviews]="quick.value()!" />
      } @placeholder {
        <p class="placeholder">Loading quick…</p>
      }
    </section>
    <section id="late">
      @defer (on immediate; hydrate when late.hasValue()) {
        <app-reviews [reviews]="late.value()!" />
      } @placeholder {
        <p class="placeholder">Loading late…</p>
      }
    </section>
  `,
})
export class CaseTwoPipe {
  protected readonly title = signal('two blocks after a pipe');
  protected readonly quick = api('quick', 700);
  protected readonly late = api('late', 2600);
}

/** The same block once per item of a `@for`: one template, several views. */
@Component({
  selector: 'case-repeat',
  imports: [Reviews],
  template: `
    @for (item of items; track item.name) {
      <section [id]="item.name">
        @defer (when item.data.hasValue(); hydrate when item.data.hasValue()) {
          <app-reviews [reviews]="item.data.value()!" />
        } @placeholder {
          <p class="placeholder">Loading {{ item.name }}…</p>
        }
      </section>
    }
  `,
})
export class CaseRepeat {
  protected readonly items = [
    { name: 'repeat-a', data: api('repeat-a', 2200) },
    { name: 'repeat-b', data: api('repeat-b', 800) },
  ];
}

/** A condition that changes before it is true: false, then 0, then true. */
@Component({
  selector: 'case-steps',
  imports: [Reviews],
  template: `
    <section id="steps">
      @defer (on immediate; hydrate when second.hasValue() || (first.hasValue() ? 0 : false)) {
        <app-reviews [reviews]="second.value()!" />
      } @placeholder {
        <p class="placeholder">Loading steps…</p>
      }
    </section>
    <p>{{ first.hasValue() }}</p>
  `,
})
export class CaseSteps {
  protected readonly first = api('steps-first', 500);
  protected readonly second = api('steps', 2100);
}

/**
 * The same condition after a pipe, where its value is not read: its first
 * change is not to a true value, and the slot found for it says so.
 */
@Component({
  selector: 'case-steps-pipe',
  imports: [Reviews, UpperCasePipe],
  template: `
    <h2>{{ title() | uppercase }}</h2>
    <section id="steps-pipe">
      @defer (on immediate; hydrate when second.hasValue() || (first.hasValue() ? 0 : false)) {
        <app-reviews [reviews]="second.value()!" />
      } @placeholder {
        <p class="placeholder">Loading steps-pipe…</p>
      }
    </section>
    <p>{{ title() }}</p>
  `,
})
export class CaseStepsPipe {
  protected readonly title = signal('steps after a pipe');
  protected readonly first = api('steps-pipe-first', 600);
  protected readonly second = api('steps-pipe', 2300);
}

@Component({
  selector: 'app-placeholders-page',
  imports: [
    CaseOnly,
    CaseTwo,
    CaseLast,
    CaseNested,
    CaseReady,
    CaseLoading,
    CaseClassInput,
    CasePipe,
    CaseLiteral,
    CasePipeCondition,
    CaseTrailingFor,
    CaseTwoPipe,
    CaseRepeat,
    CaseSteps,
    CaseStepsPipe,
  ],
  template: `
    <h1>Placeholders</h1>
    <case-only />
    <case-two />
    <case-last />
    <case-nested />
    <case-ready />
    <case-loading />
    <case-class-input />
    <case-pipe />
    <case-literal />
    <case-pipe-condition />
    <case-trailing-for />
    <case-two-pipe />
    <case-repeat />
    <case-steps />
    <case-steps-pipe />
  `,
})
export class PlaceholdersPage {}

/**
 * The condition never turns true on the server, and does in the browser: the
 * placeholder is all the server sends for the block.
 */
@Component({
  selector: 'case-client',
  imports: [Reviews],
  template: `
    <section id="client">
      @defer (when ready(); hydrate when ready()) {
        <app-reviews [reviews]="['client: first.']" />
      } @placeholder {
        <p class="placeholder">Loading client…</p>
      }
    </section>
    <p>{{ ready() }}</p>
  `,
})
export class CaseClient {
  protected readonly ready = signal(false);

  constructor() {
    afterNextRender(() => setTimeout(() => this.ready.set(true), 1500));
  }
}

/**
 * Not readable, and true from the start, so it never changes: the server
 * cannot know, leaves the placeholder and says so in its log. The browser
 * renders the content.
 */
@Component({
  selector: 'case-unread',
  imports: [Reviews, UpperCasePipe],
  template: `
    <h2>{{ title() | uppercase }}</h2>
    <section id="unread">
      @defer (when ready(); hydrate when ready()) {
        <app-reviews [reviews]="['unread: first.']" />
      } @placeholder {
        <p class="placeholder">Loading unread…</p>
      }
    </section>
  `,
})
export class CaseUnread {
  protected readonly title = signal('ready, unread');
  protected readonly ready = signal(true);
}

/** Next to them, a block the server does send. */
@Component({
  selector: 'case-sent',
  imports: [Reviews],
  template: `
    <section id="sent">
      @defer (when data.hasValue(); hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading sent…</p>
      }
    </section>
  `,
})
export class CaseSent {
  protected readonly data = api('sent', 1200);
}

@Component({
  selector: 'app-browser-placeholders-page',
  imports: [CaseClient, CaseUnread, CaseSent],
  template: `
    <h1>Left to the browser</h1>
    <case-client />
    <case-unread />
    <case-sent />
  `,
})
export class BrowserPlaceholdersPage {}
