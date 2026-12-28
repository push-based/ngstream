import { Injectable } from '@angular/core';
import { type ActivatedRouteSnapshot, BaseRouteReuseStrategy } from '@angular/router';
import { keepsPage } from '../shared/page-per-url';

/**
 * The router's own reuse of routes, with one exception: a route that says
 * `pagePerUrl()` is not kept when its part of the URL changes.
 *
 * `providePlatformRouter()` provides it. An app with a strategy of its own
 * extends this one, or asks `keepsPage()` in its `shouldReuseRoute()`.
 */
@Injectable()
export class PlatformRouteReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, curr) && keepsPage(future, curr);
  }
}
