import { DatePipe } from '@angular/common';
import { Component, inject, OnDestroy, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { Subscription } from 'rxjs';
import { LedgerIntegrityDto, Money, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { IbanPipe, MoneyPipe } from '../../../shared/pipes';
import { grosze } from '../../../shared/validators';
import { InterestJobs } from './interest-jobs';

export interface Invariant {
  key: 'a' | 'b' | 'c';
  text: string;
  ok: boolean;
  /** Shown next to the rule, e.g. the total for (a). */
  value?: Money;
}

/** The three ledger rules of NFR-REL-02, each with its result. */
export function invariants(r: LedgerIntegrityDto): Invariant[] {
  return [
    {
      key: 'a',
      text: 'The balances of all accounts add up to 0',
      ok: grosze(r.totalBalance) === 0,
      value: r.totalBalance,
    },
    {
      key: 'b',
      text: 'Every balance equals its credits minus its debits',
      ok: r.balancesMatchEntries,
    },
    {
      key: 'c',
      text: 'Every transaction has one debit and one credit of the same amount',
      ok: r.entriesBalanced,
    },
  ];
}

/**
 * Ledger integrity (US-24, D15): are the books balanced, and what the bank's own accounts
 * hold. Checked again with the button, and after a demo interest job runs (US-23).
 */
@Component({
  selector: 'app-ledger-integrity-page',
  imports: [
    DatePipe,
    IbanPipe,
    InterestJobs,
    MatButtonModule,
    MatIconModule,
    MatTableModule,
    MoneyPipe,
  ],
  templateUrl: './ledger-integrity-page.html',
  styleUrls: ['../admin-page.scss', './ledger-integrity-page.scss'],
})
export class LedgerIntegrityPage implements OnDestroy {
  private readonly api = inject(AdminApi);

  protected readonly columns = ['name', 'iban', 'balance'];
  protected readonly invariants = invariants;

  protected readonly result = signal<LedgerIntegrityDto | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private request?: Subscription;

  constructor() {
    this.check();
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  /** The check runs on the server; the last result stays on screen while it runs again. */
  protected check(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api.ledgerIntegrity().subscribe({
      next: (result) => {
        this.result.set(result);
        this.loading.set(false);
      },
      error: (problem: ProblemDetail) => {
        this.error.set(errorMessage(problem.code));
        this.loading.set(false);
      },
    });
  }
}
