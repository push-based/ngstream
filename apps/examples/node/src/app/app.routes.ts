import type { Routes } from '@angular/router';
import { ClientPage, PipePage, PlaceholderPage } from './placeholder-page';
import { ProductPage } from './product-page';

export const routes: Routes = [
  { path: '', component: ProductPage, title: 'Walking boots' },
  // PROTOTYPE
  { path: 'placeholder', component: PlaceholderPage, title: 'Placeholders' },
  { path: 'pipe', component: PipePage, title: 'Blind spot' },
  { path: 'client', component: ClientPage, title: 'Left to the browser' },
];
