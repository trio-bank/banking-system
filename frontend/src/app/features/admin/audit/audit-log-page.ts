import { DatePipe, JsonPipe } from '@angular/common';
import { Component, computed, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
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
import { debounceTime, map, merge, Subscription } from 'rxjs';
import {
  AuditEventDto,
  AuditEventQuery,
  IsoDate,
  PageResponse,
  ProblemDetail,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { dayFromIso, isoDay, provideDayFirstDates } from '../../../shared/dates/day-first-dates';

export const AUDIT_PAGE_SIZE = 20;
export const EMAIL_MAX = 254;
const TYPING_DELAY_MS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** MVP actions (docs/03 §5.8), in the order they happen in a customer's life. */
export const AUDIT_ACTIONS: readonly string[] = [
  'USER_REGISTERED',
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'USER_LOCKED',
  'USER_UNLOCKED',
  'USER_BLOCKED',
  'USER_UNBLOCKED',
  'LOGOUT',
  'ACCOUNT_OPENED',
  'ACCOUNT_RENAMED',
  'ACCOUNT_BLOCKED',
  'ACCOUNT_UNBLOCKED',
  'TRANSACTION_POSTED',
  'INTEREST_ACCRUAL_RUN',
  'INTEREST_CAPITALIZATION_RUN',
  'ADMIN_BOOTSTRAPPED',
];

/** Shown in red: something went wrong or someone was stopped. The label says it too. */
const WARNING_ACTIONS = ['LOGIN_FAILED', 'USER_LOCKED', 'USER_BLOCKED', 'ACCOUNT_BLOCKED'];

/** `LOGIN_FAILED` → "Login failed". A new action from the backend gets a label the same way. */
export function actionLabel(action: string): string {
  const words = action.toLowerCase().split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function isWarning(action: string): boolean {
  return WARNING_ACTIONS.includes(action);
}

/** Who did it: an email, "System" (jobs) or "Unknown" (a failed login without an email). */
export function actorText(e: AuditEventDto): string {
  if (e.actorEmail) return e.actorEmail;
  return e.actorRole === 'SYSTEM' ? 'System' : 'Unknown';
}

/** `failedAttempts` → "Failed attempts", `productCode` → "Product code". */
export function keyLabel(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The details as readable pairs; nested values stay JSON, empty ones a dash. */
export function detailRows(
  details: Record<string, unknown> | null,
): { key: string; value: string }[] {
  return Object.entries(details ?? {}).map(([key, value]) => ({
    key: keyLabel(key),
    value:
      value === null || value === undefined || value === ''
        ? '—'
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value),
  }));
}

/** What the URL says, e.g. ?action=LOGIN_FAILED&email=anna&page=2 (page from 1). */
export interface AuditSearch {
  from: IsoDate;
  to: IsoDate;
  actions: string[];
  email: string;
  target: string; // a whole UUID or nothing
  page: number; // 0-based, like the API
}

export const NO_AUDIT_SEARCH: AuditSearch = {
  from: '',
  to: '',
  actions: [],
  email: '',
  target: '',
  page: 0,
};

/** Anything wrong in the URL is left out instead of sent. */
export function readAuditSearch(params: ParamMap): AuditSearch {
  let from = dayFromIso(params.get('from')) ? params.get('from')! : '';
  let to = dayFromIso(params.get('to')) ? params.get('to')! : '';
  if (from && to && from > to) {
    [from, to] = [to, from];
  }
  const target = (params.get('target') ?? '').trim().toLowerCase();
  const page = Number(params.get('page'));
  return {
    from,
    to,
    actions: AUDIT_ACTIONS.filter((a) => params.getAll('action').includes(a)),
    email: (params.get('email') ?? '').trim().slice(0, EMAIL_MAX),
    target: UUID.test(target) ? target : '',
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
  };
}

/** D12 query: only the filters that are set. */
export function auditQuery(s: AuditSearch, size = AUDIT_PAGE_SIZE): AuditEventQuery {
  return {
    ...(s.from ? { from: s.from } : {}),
    ...(s.to ? { to: s.to } : {}),
    ...(s.actions.length ? { action: s.actions } : {}),
    ...(s.email ? { actorEmail: s.email } : {}),
    ...(s.target ? { targetId: s.target } : {}),
    page: s.page,
    size,
  };
}

/** The search → URL params. Empty ones are null, so they disappear from the URL. */
export function auditParams(s: AuditSearch) {
  return {
    from: s.from || null,
    to: s.to || null,
    action: s.actions.length ? s.actions : null,
    email: s.email || null,
    target: s.target || null,
    page: s.page > 0 ? s.page + 1 : null,
  };
}

/**
 * Audit log (US-22, D12): who did what and when. Read-only. The filters live in the URL;
 * a row opens to show the IP, the ids and the details as JSON.
 */
@Component({
  selector: 'app-audit-log-page',
  imports: [
    DatePipe,
    JsonPipe,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatTableModule,
    ReactiveFormsModule,
    RouterLink,
  ],
  providers: [provideDayFirstDates()],
  templateUrl: './audit-log-page.html',
  styleUrls: ['../admin-page.scss', './audit-log-page.scss'],
})
export class AuditLogPage implements OnDestroy {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly actions = AUDIT_ACTIONS;
  protected readonly label = actionLabel;
  protected readonly warning = isWarning;
  protected readonly actor = actorText;
  protected readonly detailRows = detailRows;
  protected readonly pageSize = AUDIT_PAGE_SIZE;
  protected readonly emailMax = EMAIL_MAX;
  protected readonly today = new Date();
  protected readonly columns = ['occurredAt', 'action', 'actor', 'target', 'expand'];
  protected readonly skeletonRows = [1, 2, 3, 4, 5];

  protected readonly search = toSignal(this.route.queryParamMap.pipe(map(readAuditSearch)), {
    requireSync: true,
  });
  protected readonly filtered = computed(
    () => JSON.stringify({ ...this.search(), page: 0 }) !== JSON.stringify(NO_AUDIT_SEARCH),
  );

  protected readonly period = new FormGroup({
    start: new FormControl<Date | null>(dayFromIso(this.search().from)),
    end: new FormControl<Date | null>(dayFromIso(this.search().to)),
  });
  protected readonly email = new FormControl(this.search().email, { nonNullable: true });
  protected readonly target = new FormControl(this.search().target, { nonNullable: true });
  /** A typed target id that isn't a whole UUID yet: not sent, the field says why. */
  protected readonly targetInvalid = signal(false);

  protected readonly page = signal<PageResponse<AuditEventDto> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The open row; one at a time, so the table stays readable. */
  protected readonly expanded = signal<string | null>(null);
  private request?: Subscription;

  constructor() {
    effect(() => {
      const search = this.search();
      untracked(() => {
        this.showInFields(search);
        this.load(search);
      });
    });

    merge(this.email.valueChanges, this.target.valueChanges)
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
    this.request = this.api.auditEvents(auditQuery(search)).subscribe({
      next: (page) => {
        this.page.set(page);
        this.expanded.set(null);
        this.loading.set(false);
      },
      error: (problem: ProblemDetail) => {
        this.error.set(errorMessage(problem.code));
        this.loading.set(false);
      },
    });
  }

  /**
   * A click anywhere on the row opens or closes it; the arrow button is the same click for
   * the keyboard. A click on a link inside (the transaction) only follows the link.
   */
  protected toggle(e: AuditEventDto, event?: Event): void {
    if ((event?.target as HTMLElement | null)?.closest('a')) {
      return;
    }
    this.expanded.update((id) => (id === e.id ? null : e.id));
  }

  /** The calendar closed: send the period if it changed. Only a start = that one day. */
  protected periodPicked(): void {
    const { start, end } = this.period.getRawValue();
    const from = isoDay(start);
    const to = isoDay(end) || from;
    if (from !== this.search().from || to !== this.search().to) {
      this.navigate({ from, to });
    }
  }

  protected clearPeriod(): void {
    this.period.reset();
    this.navigate({ from: '', to: '' });
  }

  protected onActions(actions: string[]): void {
    // In the list's order, so the URL doesn't depend on the click order.
    this.navigate({ actions: AUDIT_ACTIONS.filter((a) => actions.includes(a)) });
  }

  protected onPage(event: PageEvent): void {
    this.navigate({ page: event.pageIndex });
  }

  /** Also on Enter, so there's no need to wait for the pause. */
  protected applyTyped(): void {
    const target = this.target.value.trim().toLowerCase();
    this.targetInvalid.set(target !== '' && !UUID.test(target));
    const next = {
      email: this.email.value.trim(),
      target: this.targetInvalid() ? this.search().target : target,
    };
    if (next.email !== this.search().email || next.target !== this.search().target) {
      this.navigate(next, true);
    }
  }

  protected clear(): void {
    this.targetInvalid.set(false);
    this.navigate(NO_AUDIT_SEARCH);
  }

  protected count(total: number): string {
    return `${total} ${total === 1 ? 'event' : 'events'}`;
  }

  protected trackEvent = (_: number, e: AuditEventDto) => e.id;

  /** Back/Forward changes the URL: the fields show what is searched. */
  private showInFields(s: AuditSearch): void {
    const { start, end } = this.period.getRawValue();
    if (isoDay(start) !== s.from || isoDay(end) !== s.to) {
      this.period.setValue({ start: dayFromIso(s.from), end: dayFromIso(s.to) });
    }
    if (this.email.value.trim() !== s.email) {
      this.email.setValue(s.email, { emitEvent: false });
    }
    // Not while an unfinished id is typed: it would be wiped under the user's fingers.
    if (!this.targetInvalid() && this.target.value.trim().toLowerCase() !== s.target) {
      this.target.setValue(s.target, { emitEvent: false });
    }
  }

  /** Every filter change starts from the first page. */
  private navigate(change: Partial<AuditSearch>, typing = false): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: auditParams({ ...this.search(), page: 0, ...change }),
      // Typing doesn't fill the history: Back leaves the page, not one letter.
      replaceUrl: typing,
    });
  }
}
