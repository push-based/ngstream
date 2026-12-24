// PROTOTYPE: pages for `@placeholder` on the server. Each case is a component
// of its own, so each has a template, and binding slots, of its own.
import { UpperCasePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, afterNextRender, input, signal } from '@angular/core';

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

const api = (name: string, ms: number) =>
  httpResource<string[]>(() => `/api/reviews?name=${name}&ms=${ms}`);

/** The condition is the template's only binding. */
@Component({
  selector: 'case-only',
  imports: [Reviews],
  template: `
    <section id="only">
      @defer (on immediate; hydrate when data.hasValue()) {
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
      @defer (on immediate; hydrate when slow.hasValue()) {
        <app-reviews [reviews]="slow.value()!" />
      } @placeholder {
        <p class="placeholder">Loading slow…</p>
      }
    </section>
    <p [attr.data-between]="title()">between</p>
    <section id="fast">
      @defer (on immediate; hydrate when fast.hasValue()) {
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

/** The blind spot: a pure pipe earlier in the template, and the condition its last binding. */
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

/** A text binding before, and the condition last: nothing a pure function leaves behind. */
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

/** The same blind spot, made by a literal array: one given to a `@for`, which keeps no copy. */
@Component({
  selector: 'case-literal',
  imports: [Reviews],
  template: `
    <ol>
      @for (step of [1, 2]; track step) {
        <li>{{ step }}</li>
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
  protected readonly data = api('literal', 1000);
}

/** The pipe again, with a binding after the block: readable. */
@Component({
  selector: 'case-pipe-after',
  imports: [Reviews, UpperCasePipe],
  template: `
    <h2>{{ title() | uppercase }}</h2>
    <section id="after">
      @defer (on immediate; hydrate when data.hasValue()) {
        <app-reviews [reviews]="data.value()!" />
      } @placeholder {
        <p class="placeholder">Loading after…</p>
      }
    </section>
    <p>{{ title() }}</p>
  `,
})
export class CasePipeAfter {
  protected readonly title = signal('pipe before, binding after');
  protected readonly data = api('after', 1500);
}

/** The block is declared in an embedded view, and its condition is an object, not a boolean. */
@Component({
  selector: 'case-nested',
  imports: [Reviews],
  template: `
    @if (show()) {
      <section id="nested">
        @defer (on immediate; hydrate when data.value()) {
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
      @defer (on immediate; hydrate when ready()) {
        <app-reviews [reviews]="['ready: here from the start.']" />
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

/** No placeholder: as before the prototype, the content's own loading state. */
@Component({
  selector: 'case-plain',
  imports: [Reviews],
  template: `
    <section id="plain">
      @defer (on immediate; hydrate when data.hasValue()) {
        <div>
          @if (data.hasValue()) {
            <app-reviews [reviews]="data.value()" />
          } @else {
            <p class="placeholder">Loading plain…</p>
          }
        </div>
      }
    </section>
  `,
})
export class CasePlain {
  protected readonly data = api('plain', 2000);
}

@Component({
  selector: 'app-placeholder-page',
  imports: [CaseOnly, CaseTwo, CaseLast, CaseNested, CaseReady, CasePlain],
  template: `
    <h1>Placeholders</h1>
    <case-only />
    <case-two />
    <case-last />
    <case-nested />
    <case-ready />
    <case-plain />
  `,
})
export class PlaceholderPage {}

@Component({
  selector: 'app-pipe-page',
  imports: [CasePipe, CaseLiteral, CasePipeAfter],
  template: `<h1>Blind spot</h1>
    <case-pipe />
    <case-literal />
    <case-pipe-after />`,
})
export class PipePage {}

/**
 * The condition never turns true on the server, and does in the browser: the
 * placeholder is all the server ever sent for the block.
 */
@Component({
  selector: 'case-client',
  imports: [Reviews],
  template: `
    <section id="client">
      @defer (on immediate; hydrate when ready()) {
        <app-reviews [reviews]="['client: rendered in the browser.']" />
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

/** A block with a `@loading` as well: the browser must not show it over the server's content. */
@Component({
  selector: 'case-loading',
  imports: [Reviews],
  template: `
    <section id="loading">
      @defer (on immediate; hydrate when data.hasValue()) {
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
  protected readonly data = api('loading', 1200);
}

@Component({
  selector: 'app-client-page',
  imports: [CaseClient, CaseOnly, CaseLoading],
  template: `<h1>Left to the browser</h1>
    <case-client />
    <case-only />
    <case-loading />`,
})
export class ClientPage {}
