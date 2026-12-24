import { Routes } from '@angular/router';
import { ExamplePage } from '@ngstream/stream-example';
import { ClientPage, PipePage, PlaceholderPage } from './placeholder-page';

export const routes: Routes = [
  { path: '', component: ExamplePage },
  // PROTOTYPE
  { path: 'placeholder', component: PlaceholderPage },
  { path: 'pipe', component: PipePage },
  { path: 'client', component: ClientPage },
];
