import { DatePipe, Location } from '@angular/common';
import { Component, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { AdminTransactionDto, LedgerEntryDto, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { EnumLabelPipe, IbanPipe, MoneyPipe, SignedAmountPipe } from '../../../shared/pipes';
import { backUrlFrom } from '../back-to-search';

export const TRANSACTIONS_URL = '/admin/transactions';

/** The account name for a ledger entry: entries have only the account, the parties have names. */
export function entryName(t: AdminTransactionDto, entry: LedgerEntryDto): string {
  return [t.sender, t.recipient].find((p) => p.accountId === entry.accountId)?.name ?? '';
}

/** For narrow screens: PL25999000129000000000000001 → "PL25 9990 … 0001". */
export function shortIban(iban: string): string {
  const compact = iban.replace(/\s/g, '');
  return compact.length > 12
    ? `${compact.slice(0, 4)} ${compact.slice(4, 8)} … ${compact.slice(-4)}`
    : compact;
}

/** Debit takes money off the account (−), credit puts it on (+). */
export function entrySign(entry: LedgerEntryDto): 'INCOMING' | 'OUTGOING' {
  return entry.direction === 'CREDIT' ? 'INCOMING' : 'OUTGOING';
}

/** Who started it: a customer, an admin (teller) or the system (interest jobs). */
export function initiatedByText(t: AdminTransactionDto): string {
  const by = t.initiatedBy;
  return by ? `${by.email} (${by.role === 'ADMIN' ? 'Admin' : 'Customer'})` : 'System';
}

/** One transaction for the admin (US-21, D11): its data and both ledger entries. */
@Component({
  selector: 'app-transaction-details-page',
  imports: [
    DatePipe,
    EnumLabelPipe,
    IbanPipe,
    MatButtonModule,
    MatIcon,
    MatTableModule,
    MoneyPipe,
    RouterLink,
    SignedAmountPipe,
  ],
  templateUrl: './transaction-details-page.html',
  styleUrls: ['../admin-page.scss', '../admin-details.scss', './transaction-details-page.scss'],
})
export class TransactionDetailsPage implements OnDestroy {
  private readonly api = inject(AdminApi);

  /** From the route, :transactionId. */
  readonly transactionId = input.required<string>();

  // A UrlTree, so the filters of the search (?channel=…&page=…) come back too.
  protected readonly back = inject(Router).parseUrl(
    backUrlFrom(inject(Location).getState(), TRANSACTIONS_URL),
  );
  protected readonly entryColumns = ['account', 'direction', 'amount', 'balanceAfter'];
  protected readonly entryName = entryName;
  protected readonly initiatedBy = initiatedByText;
  protected readonly sign = entrySign;
  protected readonly shortIban = shortIban;

  protected readonly transaction = signal<AdminTransactionDto | null>(null);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);
  private request?: Subscription;

  constructor() {
    effect(() => {
      const id = this.transactionId();
      untracked(() => this.load(id));
    });
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  protected load(id = this.transactionId()): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.notFound.set(false);
    this.error.set(null);
    this.request = this.api.getTransaction(id).subscribe({
      next: (t) => {
        this.transaction.set(t);
        this.loading.set(false);
      },
      error: (problem: ProblemDetail) => {
        this.transaction.set(null);
        // A wrong id in the URL is "not found", not something to try again.
        if (problem.code === 'RESOURCE_NOT_FOUND') {
          this.notFound.set(true);
        } else {
          this.error.set(errorMessage(problem.code));
        }
        this.loading.set(false);
      },
    });
  }
}
