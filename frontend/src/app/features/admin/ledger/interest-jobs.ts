import { formatDate, NgTemplateOutlet } from '@angular/common';
import { Component, inject, OnDestroy, output, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Observable, Subscription } from 'rxjs';
import { JobRunResponse, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { dayFromIso, isoDay, provideDayFirstDates } from '../../../shared/dates/day-first-dates';

export type Job = 'accrual' | 'capitalization';

export interface MonthOption {
  value: string; // 2026-11, as the API wants it
  label: string; // November 2026
}

/** The last `count` finished months, newest first: the current month isn't over yet. */
export function pastMonths(today: Date, count = 12): MonthOption[] {
  return Array.from({ length: count }, (_, i) => {
    const first = new Date(today.getFullYear(), today.getMonth() - 1 - i, 1);
    return {
      value: formatDate(first, 'yyyy-MM', 'en-US'),
      label: formatDate(first, 'MMMM yyyy', 'en-US'),
    };
  });
}

/** "12.12.2026" for a day, "November 2026" for a month. */
export function jobPeriod(r: JobRunResponse): string {
  if (r.job === 'INTEREST_ACCRUAL') {
    const day = dayFromIso(r.parameter);
    return day ? formatDate(day, 'dd.MM.yyyy', 'en-US') : r.parameter;
  }
  const [y, m] = r.parameter.split('-').map(Number);
  return formatDate(new Date(y, m - 1, 1), 'MMMM yyyy', 'en-US');
}

/** Nothing processed = the date or month was already done (US-23: no extra effect). */
export const nothingChanged = (r: JobRunResponse) =>
  r.processedAccounts === 0 && r.transactionsCreated === 0;

/**
 * Demo panel on the ledger page (US-23, D13/D14): runs the nightly interest jobs by hand, so
 * interest can be shown without waiting a month. The server has them only in the local and
 * demo profiles; elsewhere it answers 404 FEATURE_DISABLED and the panel goes away.
 */
@Component({
  selector: 'app-interest-jobs',
  imports: [
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    NgTemplateOutlet,
    ReactiveFormsModule,
  ],
  providers: [provideDayFirstDates()],
  templateUrl: './interest-jobs.html',
  styleUrls: ['../admin-page.scss', './interest-jobs.scss'],
})
export class InterestJobs implements OnDestroy {
  private readonly api = inject(AdminApi);

  /** After a run, so the page checks the ledger again. */
  readonly ran = output<void>();

  protected readonly jobPeriod = jobPeriod;
  protected readonly nothingChanged = nothingChanged;

  private readonly today = new Date();
  /** The job for a day runs after that day is over (BR-21), so yesterday at the latest. */
  protected readonly yesterday = new Date(
    this.today.getFullYear(),
    this.today.getMonth(),
    this.today.getDate() - 1,
  );
  protected readonly months = pastMonths(this.today);

  protected readonly day = new FormControl<Date | null>(this.yesterday, Validators.required);
  protected readonly month = new FormControl(this.months[0].value, { nonNullable: true });

  protected readonly available = signal(true);
  protected readonly running = signal<Job | null>(null);
  protected readonly results = signal<Partial<Record<Job, JobRunResponse>>>({});
  protected readonly errors = signal<Partial<Record<Job, string>>>({});
  private request?: Subscription;

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  protected run(job: Job): void {
    if (this.running() || (job === 'accrual' && this.day.invalid)) {
      return;
    }
    const call: Observable<JobRunResponse> =
      job === 'accrual'
        ? this.api.runInterestAccrual(isoDay(this.day.value))
        : this.api.runInterestCapitalization(this.month.value);
    this.running.set(job);
    this.errors.update((e) => ({ ...e, [job]: undefined }));
    this.request = call.subscribe({
      next: (result) => {
        this.results.update((r) => ({ ...r, [job]: result }));
        this.running.set(null);
        this.ran.emit();
      },
      error: (problem: ProblemDetail) => {
        this.running.set(null);
        if (problem.code === 'FEATURE_DISABLED') {
          this.available.set(false);
          return;
        }
        this.errors.update((e) => ({ ...e, [job]: errorMessage(problem.code) }));
      },
    });
  }
}
