import { Component } from '@angular/core';
import { CaseIntro, Counter } from './parts';

/** Only `routes.ts` names this file, in an `import()`: its code is a chunk of its own. */
@Component({
  selector: 'demo-lazy',
  imports: [CaseIntro, Counter],
  template: `
    <demo-case-intro />
    <demo-counter />
  `,
})
export class LazyPage {}
