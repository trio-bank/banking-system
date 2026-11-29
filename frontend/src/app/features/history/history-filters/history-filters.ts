import { formatDate } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  NativeDateAdapter,
  provideNativeDateAdapter,
} from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { merge } from 'rxjs';
import {
  AccountHistoryQuery,
  AccountType,
  Direction,
  IsoDate,
  TransactionType,
} from '../../../core/api/models';
import { ENUM_LABELS } from '../../../shared/pipes';

/** What the user picked. Empty values = no filter. */
export interface HistoryFilterValue {
  from: IsoDate;
  to: IsoDate;
  direction: Direction | '';
  types: TransactionType[];
}

export const NO_FILTERS: HistoryFilterValue = { from: '', to: '', direction: '', types: [] };

/** Only types that can happen on this kind of account: no ATM on savings, no interest on personal. */
export const TYPES_BY_ACCOUNT: Record<AccountType, TransactionType[]> = {
  PERSONAL: ['INTERNAL_TRANSFER', 'OWN_TRANSFER', 'CASH_DEPOSIT', 'CASH_WITHDRAWAL'],
  SAVINGS: ['OWN_TRANSFER', 'INTERNAL_TRANSFER', 'INTEREST', 'TAX'],
};

/** C5 query: only the filters that are set, so the backend uses its defaults for the rest. */
export function historyQuery(
  filters: HistoryFilterValue,
  page: number,
  size: number,
): AccountHistoryQuery {
  return {
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    ...(filters.direction ? { direction: filters.direction } : {}),
    ...(filters.types.length ? { type: filters.types } : {}),
    page,
    size,
  };
}

/** How many filters are on: the dates count as one, so do the types. */
export function activeFilters(f: HistoryFilterValue): number {
  return Number(!!(f.from || f.to)) + Number(!!f.direction) + Number(f.types.length > 0);
}

type FormValue = Partial<{
  period: Partial<{ start: Date | null; end: Date | null }>;
  direction: Direction | '';
  types: TransactionType[];
}>;

function toFilters(v: FormValue): HistoryFilterValue {
  return {
    from: isoDay(v.period?.start ?? null),
    to: isoDay(v.period?.end ?? null),
    direction: v.direction ?? '',
    types: v.types ?? [],
  };
}

/** A picked day → the API's yyyy-MM-dd, in the user's own time zone. */
const isoDay = (date: Date | null): IsoDate =>
  date ? formatDate(date, 'yyyy-MM-dd', 'en-US') : '';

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
const DAY_FIRST = { dayFirst: true };

/**
 * Filters above the account history (US-12): direction always visible, the period and the
 * types behind "Filters" so they don't take the whole phone screen.
 */
@Component({
  selector: 'app-history-filters',
  imports: [
    MatButtonModule,
    MatButtonToggleModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIcon,
    MatInputModule,
    MatSelectModule,
    ReactiveFormsModule,
  ],
  // Here, not in app.config: only this lazy page needs the calendar.
  providers: [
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
  ],
  templateUrl: './history-filters.html',
  styleUrl: './history-filters.scss',
})
export class HistoryFilters {
  /** Another account → the filters start empty again. */
  readonly accountId = input.required<string>();
  readonly accountType = input<AccountType | null>(null);
  readonly changed = output<HistoryFilterValue>();

  protected readonly labels = ENUM_LABELS;
  /** The newest day there can be operations for. */
  protected readonly today = new Date();
  /** The panel with the period and types; the history hides its own Clear while it's open. */
  readonly open = signal(false);
  protected readonly types = computed(() => {
    const type = this.accountType();
    return type ? TYPES_BY_ACCOUNT[type] : [...new Set(Object.values(TYPES_BY_ACCOUNT).flat())];
  });

  // The calendar can't pick an end before the start, so the period needs no error message.
  protected readonly form = new FormGroup({
    period: new FormGroup({
      start: new FormControl<Date | null>(null),
      end: new FormControl<Date | null>(null),
    }),
    direction: new FormControl<Direction | ''>('', { nonNullable: true }),
    types: new FormControl<TransactionType[]>([], { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  private readonly current = computed(() => toFilters(this.value()));
  /** What the history has now, so the same filters are not sent twice. */
  private lastSent = NO_FILTERS;
  /** The period and types: the count on the "Filters" button (direction is always in sight). */
  protected readonly hiddenCount = computed(() => {
    const f = this.current();
    return Number(!!(f.from || f.to)) + Number(f.types.length > 0);
  });
  protected readonly hasPeriod = computed(() => !!(this.current().from || this.current().to));
  protected readonly anyActive = computed(() => activeFilters(this.current()) > 0);

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Direction and types are sent at once; the period when the calendar closes, so picking
    // the first day doesn't load a half-chosen range.
    const { direction, types } = this.form.controls;
    merge(direction.valueChanges, types.valueChanges)
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.emit());
    effect(() => {
      this.accountId();
      untracked(() => {
        // The history clears its own filters for the new account: nothing to send.
        this.lastSent = NO_FILTERS;
        this.form.reset({ period: { start: null, end: null }, direction: '', types: [] });
        this.open.set(false);
      });
    });
  }

  /** The calendar closed: send the period if it changed. */
  protected periodPicked(): void {
    this.emit();
  }

  protected clearPeriod(): void {
    this.form.controls.period.reset();
    this.emit();
  }

  /** Called by the history too, from its "No operations for these filters" message. */
  clear(): void {
    this.form.reset(
      { period: { start: null, end: null }, direction: '', types: [] },
      { emitEvent: false },
    );
    this.form.updateValueAndValidity(); // updates the counts, sends nothing
    this.emit();
  }

  private emit(): void {
    // From the form, not the signal: a control's change comes before the form's.
    const value = toFilters(this.form.getRawValue());
    if (JSON.stringify(value) !== JSON.stringify(this.lastSent)) {
      this.lastSent = value;
      this.changed.emit(value);
    }
  }
}
