import { Component } from '@angular/core';
import { CaseIntro, Counter, DataPart } from './parts';

@Component({
  selector: 'demo-data-page',
  imports: [CaseIntro, Counter, DataPart],
  template: `
    <demo-case-intro />
    <demo-counter />
    <demo-data />
  `,
})
export class DataPage {}
