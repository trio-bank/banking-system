import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, map, of, switchMap } from 'rxjs';
import { newIdempotencyKey } from '../../core/api/idempotency-key';
import {
  AccountDto,
  Money,
  ProblemDetail,
  TransactionDto,
  TransferRequest,
} from '../../core/api/models';
import { AccountsApi } from '../../core/api/services/accounts-api';
import { PaymentsApi } from '../../core/api/services/payments-api';
import { errorMessage } from '../../core/errors/error-messages';
import { PageHero } from '../../shared/components/page-hero/page-hero';
import { formatMoney, IbanPipe, MoneyPipe } from '../../shared/pipes';
import {
  fromGrosze,
  grosze,
  MoneyError,
  moneyValidator,
  normalizeAmount,
} from '../../shared/validators';

export type TransferMode = 'own' | 'other';
type Step = 'form' | 'confirm' | 'result';

export const TITLE_MAX = 140; // BR-16
/** Only the placeholder: without a title the backend sets this one itself (ADR-0011). */
export const OWN_TRANSFER_TITLE = 'Own transfer';

/** BR-16: optional, but at most 140 characters after trimming, like the backend counts. */
export function titleValidator(control: AbstractControl<string>): ValidationErrors | null {
  const length = control.value.trim().length;
  return length > TITLE_MAX
    ? { maxlength: { requiredLength: TITLE_MAX, actualLength: length } }
    : null;
}

/** Text under the amount field for a validator error. */
export function amountErrorText(error: MoneyError): string {
  switch (error) {
    case 'INVALID_FORMAT':
      return 'Enter an amount, e.g. 150 or 150,50.';
    case 'TOO_MANY_DECIMALS':
      return 'At most 2 digits after the comma.';
    case 'NOT_POSITIVE':
      return 'The amount must be more than 0.';
    default:
      return `At most ${formatMoney('1000000')} at once.`; // BR-10
  }
}

/**
 * Transfer (US-10): form → confirmation → result (docs/07 §4, §10).
 * Now only between my own accounts; "To someone else" (US-11) is the next step.
 * The Idempotency-Key is made when the confirmation opens and stays the same on retry.
 */
@Component({
  selector: 'app-transfer-page',
  imports: [
    IbanPipe,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MoneyPipe,
    NgTemplateOutlet,
    PageHero,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './transfer-page.html',
  styleUrl: './transfer-page.scss',
})
export class TransferPage {
  private readonly accountsApi = inject(AccountsApi);
  private readonly payments = inject(PaymentsApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  /** ?from=<accountId>: "Transfer" on account details starts from that account. */
  private readonly fromId = inject(ActivatedRoute).snapshot.queryParamMap.get('from');

  protected readonly titleMax = TITLE_MAX;
  protected readonly titlePlaceholder = OWN_TRANSFER_TITLE;

  protected readonly accounts = signal<AccountDto[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly mode = signal<TransferMode>('own');

  protected readonly step = signal<Step>('form');
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly transaction = signal<TransactionDto | null>(null);
  /** False if reading the accounts again after the transfer failed: no new balances then. */
  protected readonly balancesFresh = signal(false);
  private idempotencyKey: string | null = null;

  /** BR-12: only active accounts can send and receive. */
  protected readonly active = computed(
    () => this.accounts()?.filter((a) => a.status === 'ACTIVE') ?? [],
  );
  protected readonly canMoveOwn = computed(() => this.active().length >= 2);

  protected readonly form = new FormGroup({
    sourceId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    targetId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    amount: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        moneyValidator(), // BR-10: > 0, 2 decimals, up to 1 000 000
        (c: AbstractControl) => this.checkBalance(c),
      ],
    }),
    title: new FormControl('', { nonNullable: true, validators: titleValidator }),
  });

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  protected readonly source = computed(() => this.byId(this.value().sourceId));
  protected readonly target = computed(() => this.byId(this.value().targetId));
  /** BR-13: the source itself is not in the target list. */
  protected readonly targets = computed(() =>
    this.active().filter((a) => a.id !== this.value().sourceId),
  );
  protected readonly amount = computed(() => normalizeAmount(this.value().amount ?? '') ?? '');
  protected readonly titleLength = computed(() => (this.value().title ?? '').trim().length);

  /** Balances if the transfer goes through; null while the amount is empty or wrong. */
  protected readonly preview = computed((): { from: Money; to: Money } | null => {
    const from = this.source();
    const to = this.target();
    const amount = this.amount();
    if (!from || !to || !amount || this.form.controls.amount.invalid) {
      return null;
    }
    return {
      from: fromGrosze(grosze(from.balance) - grosze(amount)),
      to: fromGrosze(grosze(to.balance) + grosze(amount)),
    };
  });

  private readonly focusTarget = viewChild<ElementRef<HTMLElement>>('focusTarget');

  constructor() {
    // A new source: the target can't be the same account, and the balance limit changes.
    this.form.controls.sourceId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.keepTargetValid();
        this.form.controls.amount.updateValueAndValidity();
      });
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.accountsApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (accounts) => {
          this.accounts.set(accounts);
          this.loading.set(false);
          this.pickDefaults();
        },
        error: (problem: ProblemDetail) => {
          this.loadError.set(errorMessage(problem.code));
          this.loading.set(false);
        },
      });
  }

  /** Swaps From and To: handy for "back to savings". */
  protected swap(): void {
    const { sourceId, targetId } = this.form.getRawValue();
    this.form.patchValue({ targetId: sourceId, sourceId: targetId });
  }

  protected next(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }
    this.idempotencyKey = newIdempotencyKey();
    this.error.set(null);
    this.go('confirm');
  }

  protected back(): void {
    this.idempotencyKey = null; // the data may change, so it's a new operation
    this.error.set(null);
    this.go('form');
  }

  protected confirm(): void {
    const from = this.source();
    const to = this.target();
    if (this.sending() || !from || !to || !this.idempotencyKey) {
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    const title = this.form.controls.title.value.trim();
    // No recipient name: for own accounts the backend uses my name (BR-17).
    // No title when empty: the backend sets the default (ADR-0011).
    const request: TransferRequest = {
      sourceAccountId: from.id,
      targetIban: to.iban,
      amount: this.amount(),
      ...(title ? { title } : {}),
    };
    this.payments
      .transfer(request, this.idempotencyKey)
      .pipe(
        // The answer has no balances, so read both accounts again (one C1 call). If only
        // that fails, the money is still moved: show the result without the balances.
        switchMap((transaction) =>
          this.accountsApi.list().pipe(
            map((accounts): [TransactionDto, AccountDto[] | null] => [transaction, accounts]),
            catchError(() => of<[TransactionDto, null]>([transaction, null])),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ([transaction, accounts]) => {
          this.sending.set(false);
          this.transaction.set(transaction);
          this.balancesFresh.set(accounts !== null);
          if (accounts) {
            this.accounts.set(accounts);
          }
          this.go('result');
        },
        // Stay on the confirmation: "Confirm" again sends the same key.
        error: (problem: ProblemDetail) => {
          this.sending.set(false);
          this.error.set(errorMessage(problem.code));
        },
      });
  }

  /** Back to the form with the same accounts, the amount and title are cleared. */
  protected startOver(): void {
    this.transaction.set(null);
    this.form.patchValue({ amount: '', title: '' });
    this.form.controls.amount.markAsUntouched();
    this.form.controls.title.markAsUntouched();
    this.pickDefaults(); // an account may have been blocked meanwhile
    this.go('form');
  }

  protected amountError(): string {
    const errors = this.form.controls.amount.errors ?? {};
    if (errors['required']) return 'Enter an amount.';
    if (errors['money']) return amountErrorText(errors['money'] as MoneyError);
    if (errors['balance']) return `You have only ${formatMoney(errors['balance'] as Money)}.`;
    return '';
  }

  private byId(id: string | undefined): AccountDto | null {
    return this.active().find((a) => a.id === id) ?? null;
  }

  /** Source: ?from if it can send, else the first active account. Then a valid target. */
  private pickDefaults(): void {
    const ids = this.active().map((a) => a.id);
    const source = this.form.controls.sourceId;
    if (!ids.includes(source.value)) {
      const wanted = this.fromId && ids.includes(this.fromId) ? this.fromId : ids[0];
      source.setValue(wanted ?? '', { emitEvent: false });
    }
    this.keepTargetValid();
    this.form.controls.amount.updateValueAndValidity();
  }

  private keepTargetValid(): void {
    const target = this.form.controls.targetId;
    const ids = this.active()
      .map((a) => a.id)
      .filter((id) => id !== this.form.controls.sourceId.value);
    if (!ids.includes(target.value)) {
      target.setValue(ids[0] ?? '');
    }
  }

  // BR-11. The backend checks it too (INSUFFICIENT_FUNDS), this only saves a round trip.
  // Explicit types: the validator reads this.form, whose type depends on the validator.
  private checkBalance(control: AbstractControl): ValidationErrors | null {
    const amount = normalizeAmount((control.value as string | null) ?? '');
    // Runs once while the form is made, before this.form exists.
    const sourceId: string | undefined = this.form?.controls.sourceId.value;
    const account = this.active().find((a) => a.id === sourceId);
    return account && amount && grosze(amount) > grosze(account.balance)
      ? { balance: account.balance }
      : null;
  }

  /** New step: the clicked button is gone, so move the focus there (docs/07 §11). */
  private go(step: Step): void {
    this.step.set(step);
    afterNextRender(() => this.focusTarget()?.nativeElement.focus(), { injector: this.injector });
  }
}
