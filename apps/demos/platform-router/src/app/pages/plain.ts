import { Component } from '@angular/core';
import { CaseIntro, Counter } from './parts';

@Component({
  selector: 'demo-plain',
  imports: [CaseIntro, Counter],
  template: `
    <demo-case-intro />
    <demo-counter />
  `,
})
export class PlainPage {}
