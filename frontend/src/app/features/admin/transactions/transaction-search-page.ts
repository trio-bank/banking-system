import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { debounceTime, map, merge, Subscription } from 'rxjs';
import {
  AdminTransactionDto,
  AdminTransactionQuery,
  Channel,
  IsoDate,
  PageResponse,
  ProblemDetail,
  TransactionStatus,
  TransactionType,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { dayFromIso, isoDay, provideDayFirstDates } from '../../../shared/dates/day-first-dates';
import { EnumLabelPipe, MoneyPipe } from '../../../shared/pipes';
import { checkIban, normalizeIban } from '../../../shared/validators';

export const TRANSACTIONS_PAGE_SIZE = 20;
export const REFERENCE_MAX = 30;
const TYPING_DELAY_MS = 300;

// MVP values (docs/03 §4). Reserved ones can be added when the backend has them.
export const TRANSACTION_TYPES: readonly TransactionType[] = [
  'INTERNAL_TRANSFER',
  'OWN_TRANSFER',
  'CASH_DEPOSIT',
  'CASH_WITHDRAWAL',
  'INTEREST',
  'TAX',
];
export const TRANSACTION_STATUSES: readonly TransactionStatus[] = [
  'COMPLETED',
  'PENDING',
  'REJECTED',
  'CANCELLED',
];
export const CHANNELS: readonly Channel[] = ['WEB', 'ATM', 'BRANCH', 'SYSTEM'];

/**
 * What the URL says, e.g. ?from=2026-12-01&type=CASH_DEPOSIT&type=TAX&channel=BRANCH&page=2
 * (page counted from 1, left out for the first). Empty = no filter.
 */
export interface TransactionSearch {
  from: IsoDate;
  to: IsoDate;
  types: TransactionType[];
  status: TransactionStatus | null;
  channel: Channel | null;
  iban: string; // normalized, only a valid one
  reference: string; // upper case
  page: number; // 0-based, like the API
}

export const NO_SEARCH: TransactionSearch = {
  from: '',
  to: '',
  types: [],
  status: null,
  channel: null,
  iban: '',
  reference: '',
  page: 0,
};

/** Anything wrong in the URL (typed by hand, old link) is left out instead of sent. */
export function readSearch(params: ParamMap): TransactionSearch {
  const oneOf = <T extends string>(value: string | null, list: readonly T[]) =>
    value && list.includes(value as T) ? (value as T) : null;
  let from = dayFromIso(params.get('from')) ? params.get('from')! : '';
  let to = dayFromIso(params.get('to')) ? params.get('to')! : '';
  if (from && to && from > to) {
    [from, to] = [to, from];
  }
  const iban = normalizeIban(params.get('iban') ?? '');
  const reference = (params.get('ref') ?? '').trim().toUpperCase();
  const page = Number(params.get('page'));
  return {
    from,
    to,
    types: TRANSACTION_TYPES.filter((t) => params.getAll('type').includes(t)),
    status: oneOf(params.get('status'), TRANSACTION_STATUSES),
    channel: oneOf(params.get('channel'), CHANNELS),
    iban: iban && !checkIban(iban) ? iban : '',
    reference: reference.slice(0, REFERENCE_MAX),
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
  };
}

/** D10 query: only the filters that are set. */
export function searchQuery(
  s: TransactionSearch,
  size = TRANSACTIONS_PAGE_SIZE,
): AdminTransactionQuery {
  return {
    ...(s.from ? { from: s.from } : {}),
    ...(s.to ? { to: s.to } : {}),
    ...(s.types.length ? { type: s.types } : {}),
    ...(s.status ? { status: s.status } : {}),
    ...(s.channel ? { channel: s.channel } : {}),
    ...(s.iban ? { iban: s.iban } : {}),
    ...(s.reference ? { reference: s.reference } : {}),
    page: s.page,
    size,
  };
}

/** The search → URL params. Empty ones are null, so they disappear from the URL. */
export function searchParams(s: TransactionSearch) {
  return {
    from: s.from || null,
    to: s.to || null,
    type: s.types.length ? s.types : null,
    status: s.status,
    channel: s.channel,
    iban: s.iban || null,
    ref: s.reference || null,
    page: s.page > 0 ? s.page + 1 : null,
  };
}

export function isFiltered(s: TransactionSearch): boolean {
  return JSON.stringify({ ...s, page: 0 }) !== JSON.stringify(NO_SEARCH);
}

/**
 * Admin transaction search (US-21, D10). The search lives in the URL, so Back from the
 * details brings the same results again.
 */
@Component({
  selector: 'app-transaction-search-page',
  imports: [
    DatePipe,
    EnumLabelPipe,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatTableModule,
    MoneyPipe,
    ReactiveFormsModule,
    RouterLink,
  ],
  providers: [provideDayFirstDates()],
  templateUrl: './transaction-search-page.html',
  styleUrls: ['../admin-page.scss', './transaction-search-page.scss'],
})
export class TransactionSearchPage implements OnDestroy {
  private readonly api = inject(AdminApi);
  // The details page gets this URL, so its back link comes back to the same search.
  protected readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly types = TRANSACTION_TYPES;
  protected readonly statuses = TRANSACTION_STATUSES;
  protected readonly channels = CHANNELS;
  // Not null: mat-select shows null as "nothing chosen", and the box would look empty.
  protected readonly all = 'ALL';
  protected readonly pageSize = TRANSACTIONS_PAGE_SIZE;
  protected readonly referenceMax = REFERENCE_MAX;
  protected readonly today = new Date();
  protected readonly columns = ['date', 'reference', 'type', 'channel', 'amount', 'status'];
  protected readonly skeletonRows = [1, 2, 3, 4, 5];

  protected readonly search = toSignal(this.route.queryParamMap.pipe(map(readSearch)), {
    requireSync: true,
  });
  protected readonly filtered = computed(() => isFiltered(this.search()));

  // The calendar can't pick an end before the start, so the period needs no error message.
  protected readonly period = new FormGroup({
    start: new FormControl<Date | null>(dayFromIso(this.search().from)),
    end: new FormControl<Date | null>(dayFromIso(this.search().to)),
  });
  protected readonly iban = new FormControl(this.search().iban, { nonNullable: true });
  protected readonly reference = new FormControl(this.search().reference, { nonNullable: true });
  /** A typed IBAN that isn't valid yet: not sent, the field says why. */
  protected readonly ibanInvalid = signal(false);

  protected readonly page = signal<PageResponse<AdminTransactionDto> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private request?: Subscription;

  constructor() {
    effect(() => {
      const search = this.search();
      untracked(() => {
        this.showInFields(search);
        this.load(search);
      });
    });

    // Typed filters: sent after a short pause, so not on every key.
    merge(this.iban.valueChanges, this.reference.valueChanges)
      .pipe(debounceTime(TYPING_DELAY_MS), takeUntilDestroyed())
      .subscribe(() => this.applyTyped());
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  protected load(search = this.search()): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api.searchTransactions(searchQuery(search)).subscribe({
      next: (page) => {
        this.page.set(page);
        this.loading.set(false);
      },
      error: (problem: ProblemDetail) => {
        this.error.set(errorMessage(problem.code));
        this.loading.set(false);
      },
    });
  }

  /** The calendar closed: send the period if it changed. */
  protected periodPicked(): void {
    const { start, end } = this.period.getRawValue();
    const from = isoDay(start);
    // Only a start picked: that one day.
    const to = isoDay(end) || from;
    if (from !== this.search().from || to !== this.search().to) {
      this.navigate({ from, to });
    }
  }

  protected clearPeriod(): void {
    this.period.reset();
    this.navigate({ from: '', to: '' });
  }

  protected onTypes(types: TransactionType[]): void {
    // Kept in the same order as the list, so the URL doesn't depend on the click order.
    this.navigate({ types: TRANSACTION_TYPES.filter((t) => types.includes(t)) });
  }

  protected onStatus(value: TransactionStatus | 'ALL'): void {
    this.navigate({ status: value === this.all ? null : value });
  }

  protected onChannel(value: Channel | 'ALL'): void {
    this.navigate({ channel: value === this.all ? null : value });
  }

  protected onPage(event: PageEvent): void {
    this.navigate({ page: event.pageIndex });
  }

  /** Enter in a typed field: no need to wait for the pause. */
  protected applyTyped(): void {
    const iban = normalizeIban(this.iban.value);
    this.ibanInvalid.set(iban !== '' && checkIban(iban) !== null);
    const reference = this.reference.value.trim().toUpperCase();
    const next = { iban: this.ibanInvalid() ? this.search().iban : iban, reference };
    if (next.iban !== this.search().iban || next.reference !== this.search().reference) {
      this.navigate(next, true);
    }
  }

  protected clear(): void {
    this.ibanInvalid.set(false);
    this.navigate(NO_SEARCH);
  }

  protected count(total: number): string {
    return `${total} ${total === 1 ? 'transaction' : 'transactions'}`;
  }

  protected trackTransaction = (_: number, t: AdminTransactionDto) => t.id;

  /** Back/Forward changes the URL: the fields show what is searched. */
  private showInFields(s: TransactionSearch): void {
    const start = dayFromIso(s.from);
    const end = dayFromIso(s.to);
    if (
      isoDay(this.period.value.start ?? null) !== s.from ||
      isoDay(this.period.value.end ?? null) !== s.to
    ) {
      this.period.setValue({ start, end }, { emitEvent: false });
    }
    // Not while an invalid IBAN is being typed: it would be wiped under the user's fingers.
    if (!this.ibanInvalid() && normalizeIban(this.iban.value) !== s.iban) {
      this.iban.setValue(s.iban, { emitEvent: false });
    }
    if (this.reference.value.trim().toUpperCase() !== s.reference) {
      this.reference.setValue(s.reference, { emitEvent: false });
    }
  }

  /** Every filter change starts from the first page. */
  private navigate(change: Partial<TransactionSearch>, typing = false): void {
    const next = { ...this.search(), page: 0, ...change };
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: searchParams(next),
      // Typing doesn't fill the history: Back leaves the page, not one letter.
      replaceUrl: typing,
    });
  }
}
