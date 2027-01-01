import { Component } from '@angular/core';
import { CaseIntro, Counter, DataPart } from './parts';

/** As `lazy.ts`: loaded with an `import()`. */
@Component({
  selector: 'demo-lazy-data-page',
  imports: [CaseIntro, Counter, DataPart],
  template: `
    <demo-case-intro />
    <demo-counter />
    <demo-data />
  `,
})
export class LazyDataPage {}
