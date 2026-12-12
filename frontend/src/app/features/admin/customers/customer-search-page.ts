import { Component, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { debounceTime, map, Subscription } from 'rxjs';
import {
  AdminCustomerSummaryDto,
  PageResponse,
  ProblemDetail,
  UserStatus,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { EnumLabelPipe } from '../../../shared/pipes';

export const CUSTOMERS_PAGE_SIZE = 20;
export const QUERY_MIN = 2; // D1
export const QUERY_MAX = 100;
const TYPING_DELAY_MS = 300;

export const USER_STATUSES: readonly UserStatus[] = [
  'ACTIVE',
  'LOCKED',
  'BLOCKED',
  'PENDING_VERIFICATION',
  'CLOSED',
];

/** What the URL says: ?q=nowak&status=BLOCKED&page=2 (page counted from 1, left out for the first). */
export interface CustomerSearch {
  q: string;
  status: UserStatus | null;
  page: number; // 0-based, like the API
}

export function readSearch(params: ParamMap): CustomerSearch {
  const q = (params.get('q') ?? '').trim();
  const status = params.get('status') as UserStatus | null;
  const page = Number(params.get('page'));
  return {
    q: q.length >= QUERY_MIN ? q.slice(0, QUERY_MAX) : '',
    status: status && USER_STATUSES.includes(status) ? status : null,
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
  };
}

/**
 * Admin customer search (US-17, D1). The search lives in the URL, so Back from the details
 * page brings the same results again.
 */
@Component({
  selector: 'app-customer-search-page',
  imports: [
    EnumLabelPipe,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatTableModule,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './customer-search-page.html',
  styleUrls: ['../admin-page.scss', './customer-search-page.scss'],
})
export class CustomerSearchPage implements OnDestroy {
  private readonly api = inject(AdminApi);
  // The details page gets this URL, so its "Customers" link comes back to the same search.
  protected readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly statuses = USER_STATUSES;
  // Not null: mat-select shows null as "nothing chosen", and the box would look empty.
  protected readonly all = 'ALL';
  protected readonly pageSize = CUSTOMERS_PAGE_SIZE;
  protected readonly queryMax = QUERY_MAX;
  protected readonly columns = ['customerNumber', 'name', 'email', 'userStatus'];
  protected readonly skeletonRows = [1, 2, 3, 4, 5];

  protected readonly search = toSignal(this.route.queryParamMap.pipe(map(readSearch)), {
    requireSync: true,
  });
  protected readonly query = new FormControl(this.search().q, { nonNullable: true });
  /** One letter typed: not sent, a hint says why. */
  protected readonly tooShort = signal(false);

  protected readonly page = signal<PageResponse<AdminCustomerSummaryDto> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private request?: Subscription;

  constructor() {
    effect(() => {
      const search = this.search();
      untracked(() => {
        // Back/Forward changes the URL: the box shows what is searched.
        if (this.query.value.trim() !== search.q && !this.tooShort()) {
          this.query.setValue(search.q, { emitEvent: false });
        }
        this.load(search);
      });
    });

    this.query.valueChanges
      .pipe(debounceTime(TYPING_DELAY_MS), takeUntilDestroyed())
      .subscribe((value) => {
        const q = value.trim();
        this.tooShort.set(q.length > 0 && q.length < QUERY_MIN);
        if (!this.tooShort() && q !== this.search().q) {
          this.navigate({ q, page: 0 });
        }
      });
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  protected load(search = this.search()): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api
      .searchCustomers({
        query: search.q,
        userStatus: search.status ?? undefined,
        page: search.page,
        size: CUSTOMERS_PAGE_SIZE,
      })
      .subscribe({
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

  protected onStatus(value: UserStatus | 'ALL'): void {
    this.navigate({ status: value === this.all ? null : value, page: 0 });
  }

  protected onPage(event: PageEvent): void {
    this.navigate({ page: event.pageIndex });
  }

  protected clear(): void {
    this.query.setValue('', { emitEvent: false });
    this.tooShort.set(false);
    this.navigate({ q: '', status: null, page: 0 });
  }

  protected filtered(): boolean {
    const { q, status } = this.search();
    return q !== '' || status !== null;
  }

  protected count(total: number): string {
    return `${total} ${total === 1 ? 'customer' : 'customers'}`;
  }

  protected trackCustomer = (_: number, c: AdminCustomerSummaryDto) => c.customerId;

  private navigate(change: Partial<CustomerSearch>): void {
    const next = { ...this.search(), ...change };
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: next.q || null,
        status: next.status,
        page: next.page > 0 ? next.page + 1 : null,
      },
      // Typing doesn't fill the history: Back leaves the page, not one letter.
      replaceUrl: change.q !== undefined,
    });
  }
}
