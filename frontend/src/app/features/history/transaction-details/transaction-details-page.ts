import { Clipboard } from '@angular/cdk/clipboard';
import { DatePipe, Location } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { catchError, forkJoin, of, Subscription } from 'rxjs';
import {
  AccountDto,
  Direction,
  PartyDto,
  ProblemDetail,
  TransactionDto,
} from '../../../core/api/models';
import { AccountsApi } from '../../../core/api/services/accounts-api';
import { PaymentsApi } from '../../../core/api/services/payments-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { PageHero } from '../../../shared/components/page-hero/page-hero';
import { EnumLabelPipe, IbanPipe, MoneyPipe, SignedAmountPipe } from '../../../shared/pipes';
import { operationIcon } from '../operation-icon';
import { bankSide, PartyLabel } from '../party-label';

const IBAN = new IbanPipe();

/** Booked more than this after it was made: then both dates are worth showing. */
const BOOKED_LATER_MS = 60_000;

/**
 * Which way the money went for me. Both sides mine (own transfer) → null: it only moved,
 * so no sign and no colour, as on the dashboard.
 */
export function directionForMe(t: TransactionDto): Direction | null {
  if (t.sender.ownAccount && t.recipient.ownAccount) {
    return null;
  }
  return t.recipient.ownAccount ? 'INCOMING' : 'OUTGOING';
}

/**
 * One side as the customer reads it: my account by its name (my own name twice says
 * nothing in an own transfer), cash as "Cash · ATM", anyone else by the name and IBAN.
 */
export function partyLabel(
  party: PartyDto,
  t: TransactionDto,
  myAccounts: readonly AccountDto[],
): PartyLabel {
  if (!party.iban) {
    return bankSide(party.name, t.type, t.channel);
  }
  const mine = party.ownAccount ? myAccounts.find((a) => a.iban === party.iban) : undefined;
  return { name: mine?.name ?? party.name, detail: IBAN.transform(party.iban) };
}

/** Transaction details (US-13): everything about one operation, from T2. */
@Component({
  selector: 'app-transaction-details-page',
  imports: [
    DatePipe,
    EnumLabelPipe,
    MatButtonModule,
    MatIcon,
    MoneyPipe,
    PageHero,
    SignedAmountPipe,
  ],
  templateUrl: './transaction-details-page.html',
  styleUrl: './transaction-details-page.scss',
})
export class TransactionDetailsPage implements OnDestroy {
  private readonly payments = inject(PaymentsApi);
  private readonly accounts = inject(AccountsApi);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly clipboard = inject(Clipboard);
  private readonly snackBar = inject(MatSnackBar);

  /** From the route `/app/transactions/:transactionId`. */
  readonly transactionId = input.required<string>();

  protected readonly transaction = signal<TransactionDto | null>(null);
  /** Only for the names of my accounts; empty if C1 failed, then the names from T2 stay. */
  private readonly myAccounts = signal<AccountDto[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notFound = signal(false);

  protected readonly direction = computed(() => {
    const t = this.transaction();
    return t ? directionForMe(t) : null;
  });
  protected readonly icon = computed(() => {
    const t = this.transaction();
    return t ? operationIcon({ type: t.type, direction: this.direction() ?? 'OUTGOING' }) : '';
  });
  protected readonly from = computed(() => this.side('sender'));
  protected readonly to = computed(() => this.side('recipient'));
  /** Shown only when it differs from the date: not booked yet, or booked later. */
  protected readonly booked = computed((): string | null | 'not-yet' => {
    const t = this.transaction();
    if (!t) return null;
    if (!t.bookedAt) return 'not-yet';
    const later = Date.parse(t.bookedAt) - Date.parse(t.createdAt) > BOOKED_LATER_MS;
    return later ? t.bookedAt : null;
  });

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
    this.transaction.set(null);
    this.loading.set(true);
    this.error.set(null);
    this.notFound.set(false);
    this.request = forkJoin([
      this.payments.getTransaction(id),
      this.accounts.list().pipe(catchError(() => of<AccountDto[]>([]))),
    ]).subscribe({
      next: ([transaction, accounts]) => {
        this.myAccounts.set(accounts);
        this.transaction.set(transaction);
        this.loading.set(false);
      },
      error: (problem: ProblemDetail) => {
        // Not mine and not existing look the same on purpose (US-13): both are a 404.
        if (problem.code === 'RESOURCE_NOT_FOUND') {
          this.notFound.set(true);
        } else {
          this.error.set(errorMessage(problem.code));
        }
        this.loading.set(false);
      },
    });
  }

  /** The reference is what the customer gives to confirm a payment. */
  protected copyReference(reference: string): void {
    const copied = this.clipboard.copy(reference);
    this.snackBar.open(copied ? 'Reference copied' : 'Could not copy the reference', undefined, {
      duration: 3000,
    });
  }

  /** Back where the user came from (history, transfer result); opened by a link → Home. */
  protected back(): void {
    if (this.router.lastSuccessfulNavigation()?.previousNavigation) {
      this.location.back();
    } else {
      void this.router.navigateByUrl('/app/dashboard');
    }
  }

  private side(which: 'sender' | 'recipient'): PartyLabel | null {
    const t = this.transaction();
    return t ? partyLabel(t[which], t, this.myAccounts()) : null;
  }
}
