import { formatDate } from '@angular/common';
import { Injectable, Provider } from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  NativeDateAdapter,
  provideNativeDateAdapter,
} from '@angular/material/core';
import { IsoDate } from '../../core/api/models';

/** A picked day → the API's yyyy-MM-dd, in the user's own time zone. */
export const isoDay = (date: Date | null): IsoDate =>
  date ? formatDate(date, 'yyyy-MM-dd', 'en-US') : '';

/** yyyy-MM-dd (e.g. from the URL) → that day at local midnight. Null if it isn't a real day. */
export function dayFromIso(value: string | null): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) {
    return null;
  }
  const [, y, m, d] = match.map(Number);
  const date = new Date(y, m - 1, d);
  // new Date(2026, 1, 31) quietly becomes 3 March, so check it's the same day.
  return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

const DAY_FIRST = { dayFirst: true };

/**
 * Dates in the field as dd.MM.yyyy, like everywhere in the app, whatever language the
 * browser has; the calendar itself stays in English like the rest of the UI.
 */
@Injectable()
class DayFirstDateAdapter extends NativeDateAdapter {
  override format(date: Date, displayFormat: object): string {
    return displayFormat === DAY_FIRST
      ? formatDate(date, 'dd.MM.yyyy', 'en-US')
      : super.format(date, displayFormat);
  }
}

/**
 * For a component with a date picker. In its `providers`, not in app.config: only the lazy
 * pages with a calendar need it.
 */
export function provideDayFirstDates(): Provider[] {
  return [
    provideNativeDateAdapter(),
    { provide: DateAdapter, useClass: DayFirstDateAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        parse: { dateInput: null },
        display: {
          dateInput: DAY_FIRST,
          monthYearLabel: { year: 'numeric', month: 'short' },
          dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
          monthYearA11yLabel: { year: 'numeric', month: 'long' },
        },
      },
    },
  ];
}
