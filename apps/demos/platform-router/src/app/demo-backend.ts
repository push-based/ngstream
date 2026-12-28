import { isPlatformBrowser } from '@angular/common';
import {
  type HttpBackend,
  type HttpEvent,
  type HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { PLATFORM_ID, Service, inject, signal } from '@angular/core';
import { type Observable, map, timer } from 'rxjs';

/** Where a response was produced. With fragments working, always the server. */
export type AnsweredBy = 'server' | 'browser';

export interface TrailSummary {
  id: number;
  name: string;
  region: string;
  km: number;
}

export interface Trail extends TrailSummary {
  ascentM: number;
  grade: 'easy' | 'moderate' | 'hard';
  description: string;
}

export interface TrailReport {
  author: string;
  days: number;
  text: string;
}

export interface TrailsResponse {
  trails: TrailSummary[];
  answeredBy: AnsweredBy;
}

export interface TrailResponse {
  trail: Trail;
  /** The trail after this one, for the link that keeps the page's component. */
  next: TrailSummary;
  answeredBy: AnsweredBy;
}

export interface ReportsResponse {
  reports: TrailReport[];
  answeredBy: AnsweredBy;
}

export interface TrailToday extends TrailSummary {
  open: boolean;
  /** What is underfoot, in a few words. */
  ground: string;
}

export interface TodayResponse {
  trails: TrailToday[];
  answeredBy: AnsweredBy;
}

/** A part of the mountains, with a page of its own: see `REGIONS`. */
export interface Region {
  /** What its URL has: `/region/<slug>`. */
  slug: string;
  name: string;
  about: string;
}

export interface RegionTrailsResponse {
  trails: TrailSummary[];
  answeredBy: AnsweredBy;
}

export interface Hut {
  name: string;
  altitudeM: number;
  beds: number;
  /** How many of them are free tonight: this is what changes by the hour. */
  bedsFree: number;
}

export interface HutsResponse {
  huts: Hut[];
  answeredBy: AnsweredBy;
}

/** How long each endpoint takes, in milliseconds: on the server and in the browser alike. */
export const DELAYS = {
  trails: 150,
  trail: 250,
  reports: 600,
  today: 400,
  regionTrails: 300,
  huts: 350,
} as const;

/**
 * The regions. Not behind the API: a region's page needs its name the moment
 * it is created, and the same on the server and in the browser.
 */
export const REGIONS: readonly Region[] = [
  {
    slug: 'north-range',
    name: 'North range',
    about: 'The high ground: two long days above the tree line, and the only glacier in view.',
  },
  {
    slug: 'foothills',
    name: 'Foothills',
    about: 'Villages, meadows and streams. Every walk here ends near a bus stop.',
  },
  {
    slug: 'east-wall',
    name: 'East wall',
    about: 'One face of rock, with steps cut into it. For dry days and steady feet.',
  },
  {
    slug: 'lowlands',
    name: 'Lowlands',
    about: 'Reed beds and open water, flat all the way, and best early in the day.',
  },
];

const HUTS: Record<string, Hut[]> = {
  'north-range': [
    { name: 'Saddle Hut', altitudeM: 2140, beds: 36, bedsFree: 4 },
    { name: 'Tarn Bivouac', altitudeM: 2410, beds: 8, bedsFree: 0 },
    { name: 'Glacier View Lodge', altitudeM: 1890, beds: 52, bedsFree: 17 },
  ],
  foothills: [
    { name: 'Mill House', altitudeM: 640, beds: 24, bedsFree: 9 },
    { name: 'Spring Barn', altitudeM: 910, beds: 14, bedsFree: 2 },
  ],
  'east-wall': [{ name: 'Wall Foot Refuge', altitudeM: 1320, beds: 18, bedsFree: 0 }],
  lowlands: [],
};

const TRAILS: Trail[] = [
  {
    id: 1,
    name: 'Larch Saddle',
    region: 'North range',
    km: 11.4,
    ascentM: 720,
    grade: 'moderate',
    description:
      'A steady climb through larch forest to a broad saddle, with the glacier in view for the last hour.',
  },
  {
    id: 2,
    name: 'Three Tarns',
    region: 'North range',
    km: 16.8,
    ascentM: 1040,
    grade: 'hard',
    description:
      'Three small lakes on one long ridge walk. The second tarn is the usual turning point when the weather closes in.',
  },
  {
    id: 3,
    name: 'Mill Valley Loop',
    region: 'Foothills',
    km: 7.2,
    ascentM: 210,
    grade: 'easy',
    description:
      'A loop along the stream and back over the meadows, past the ruin of the old sawmill.',
  },
  {
    id: 4,
    name: 'Granite Steps',
    region: 'East wall',
    km: 9.6,
    ascentM: 880,
    grade: 'hard',
    description:
      'Cut steps and fixed chains up the east wall. Short, steep and exposed; not for wet days.',
  },
  {
    id: 5,
    name: 'Heron Marsh Boardwalk',
    region: 'Lowlands',
    km: 4.5,
    ascentM: 15,
    grade: 'easy',
    description:
      'A flat boardwalk through the reed beds, with two hides. Best an hour after sunrise.',
  },
  {
    id: 6,
    name: 'Cold Spring Traverse',
    region: 'Foothills',
    km: 13.1,
    ascentM: 560,
    grade: 'moderate',
    description:
      'A hillside traverse between two villages, crossing five springs. A bus runs back from the far end.',
  },
];

/** How each trail is today, in the order of `TRAILS`. */
const TODAY: Pick<TrailToday, 'open' | 'ground'>[] = [
  { open: true, ground: 'Dry, firm' },
  { open: true, ground: 'Snow patches above the second tarn' },
  { open: true, ground: 'Muddy by the stream' },
  { open: false, ground: 'Wet rock, chains iced' },
  { open: true, ground: 'Dry boards' },
  { open: true, ground: 'Soft after rain' },
];

const REPORTS: TrailReport[] = [
  {
    author: 'Ines',
    days: 2,
    text: 'Dry and clear all the way. The upper section is free of snow.',
  },
  {
    author: 'Tobias',
    days: 5,
    text: 'One fallen tree after the second bridge, easy to step over.',
  },
  { author: 'Maya', days: 9, text: 'Muddy in the shade. Poles were worth carrying.' },
];

/**
 * A fake API that lives inside the app, on the server and in the browser, so
 * the demo needs no network and every delay is under its control.
 *
 *   GET /api/trails               the catalogue
 *   GET /api/trails/<id>          one trail
 *   GET /api/trails/<id>/reports  what walkers said about it, slowest of them
 *   GET /api/today                which trails are open today
 *   GET /api/regions/<slug>/trails  the trails of one region
 *   GET /api/regions/<slug>/huts    its huts, and the beds that are free tonight
 *
 * Requests still go through `HttpClient` and its interceptors, so the transfer
 * cache stores them exactly as it would for a real API.
 *
 * In the browser it also counts every request that actually reaches it. A page
 * hydrated from a fragment asks for the same data the server rendered it from,
 * and is answered from the fragment's transfer state: the count does not move.
 */
@Service()
export class DemoBackend implements HttpBackend {
  private readonly answeredBy: AnsweredBy = isPlatformBrowser(inject(PLATFORM_ID))
    ? 'browser'
    : 'server';

  /** Requests the browser sent itself, rather than taking from a server render. */
  readonly browserRequests = signal(0);

  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    if (this.answeredBy === 'browser') {
      this.browserRequests.update((count) => count + 1);
    }

    const path = new URL(request.urlWithParams, 'http://demo.invalid').pathname;
    const [id, sub] = path
      .replace('/api/trails', '')
      .split('/')
      .filter((segment) => segment !== '');
    const answeredBy = this.answeredBy;
    const answer = (delayMs: number, body: unknown, status = 200) =>
      timer(delayMs).pipe(
        map(() => new HttpResponse({ status, url: request.urlWithParams, body })),
      );

    if (path.startsWith('/api/regions/')) {
      const [slug, what] = path.slice('/api/regions/'.length).split('/');
      const region = REGIONS.find((one) => one.slug === slug);
      if (what === 'huts') {
        const huts = HUTS[slug ?? ''] ?? [];
        return answer(DELAYS.huts, { huts, answeredBy } satisfies HutsResponse);
      }
      const trails = TRAILS.filter((trail) => trail.region === region?.name).map(
        ({ id, name, region: of, km }) => ({ id, name, region: of, km }),
      );
      return answer(DELAYS.regionTrails, { trails, answeredBy } satisfies RegionTrailsResponse);
    }

    if (path === '/api/today') {
      const trails = TRAILS.map(({ id, name, region, km }, index) => ({
        id,
        name,
        region,
        km,
        ...TODAY[index]!,
      }));
      return answer(DELAYS.today, { trails, answeredBy } satisfies TodayResponse);
    }

    if (id === undefined) {
      const trails = TRAILS.map(({ id, name, region, km }) => ({ id, name, region, km }));
      return answer(DELAYS.trails, { trails, answeredBy } satisfies TrailsResponse);
    }

    const index = TRAILS.findIndex((trail) => String(trail.id) === id);
    const trail = TRAILS[index];
    if (trail === undefined) {
      // Not an error response: a missing trail is something the page shows.
      return answer(DELAYS.trail, null);
    }
    if (sub === 'reports') {
      const reports = REPORTS.map((report) => ({ ...report, days: report.days + index }));
      return answer(DELAYS.reports, { reports, answeredBy } satisfies ReportsResponse);
    }

    const { id: nextId, name, region, km } = TRAILS[(index + 1) % TRAILS.length]!;
    return answer(DELAYS.trail, {
      trail,
      next: { id: nextId, name, region, km },
      answeredBy,
    } satisfies TrailResponse);
  }
}
