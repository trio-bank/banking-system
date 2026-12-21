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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { newIdempotencyKey } from '../../../core/api/idempotency-key';
import {
  AdminPartyDto,
  AdminTransactionDto,
  BranchCashRequest,
  Money,
  ProblemDetail,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { formatMoney, IbanPipe, MoneyPipe, SignedAmountPipe } from '../../../shared/pipes';
import {
  formatIbanInput,
  ibanValidator,
  MoneyError,
  moneyValidator,
  normalizeAmount,
  normalizeIban,
  TITLE_MAX,
  titleValidator,
} from '../../../shared/validators';
import { focusFirstInvalid } from '../../../shared/forms/focus-first-invalid';

export type BranchKind = 'deposit' | 'withdrawal';
type Step = 'form' | 'confirm' | 'result';

/** BR-19: at the branch any amount from 1 grosz, no banknote rule. */
export const BRANCH_LIMITS = { min: 0.01, max: 100_000 };

/** Placeholders only: without a title the backend sets these (ADR-0011, docs/03 §7). */
const TEXTS: Record<
  BranchKind,
  { operation: string; busy: string; done: string; direction: 'INCOMING' | 'OUTGOING' }
> = {
  deposit: {
    operation: 'Branch cash deposit',
    busy: 'Depositing…',
    done: 'Cash deposited',
    direction: 'INCOMING',
  },
  withdrawal: {
    operation: 'Branch cash withdrawal',
    busy: 'Withdrawing…',
    done: 'Cash withdrawn',
    direction: 'OUTGOING',
  },
};

/** Text under the amount field for a validator error. */
export function amountErrorText(error: MoneyError): string {
  switch (error) {
    case 'INVALID_FORMAT':
      return 'Enter an amount, e.g. 250.50.';
    case 'TOO_MANY_DECIMALS':
      return 'Use at most 2 decimal places.';
    default:
      return `From ${formatMoney('0.01')} to ${formatMoney('100000.00')}.`;
  }
}

/** The customer's side of a branch operation: the party that isn't the bank's cash. */
export function customerParty(t: AdminTransactionDto): AdminPartyDto {
  return t.type === 'CASH_WITHDRAWAL' ? t.sender : t.recipient;
}

/** The customer's balance after the operation, from its ledger entry. */
export function balanceAfter(t: AdminTransactionDto): Money | null {
  const iban = customerParty(t).iban;
  return t.entries.find((e) => e.iban === iban)?.balanceAfter ?? null;
}

/**
 * Teller cash (US-20): form → confirmation → result, like the ATM (docs/07 §4, §10).
 * The Idempotency-Key is made when the confirmation opens and stays the same on retry,
 * so a double click or a lost answer can't book the cash twice.
 */
@Component({
  selector: 'app-branch-cash-page',
  imports: [
    IbanPipe,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MoneyPipe,
    ReactiveFormsModule,
    RouterLink,
    SignedAmountPipe,
  ],
  templateUrl: './branch-cash-page.html',
  styleUrls: ['../admin-page.scss', './branch-cash-page.scss'],
})
export class BranchCashPage {
  private readonly api = inject(AdminApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly titleMax = TITLE_MAX;
  protected readonly limitsHint = `From ${formatMoney('0.01')} to ${formatMoney('100000.00')}`;

  protected readonly kind = signal<BranchKind>('deposit');
  protected readonly texts = computed(() => TEXTS[this.kind()]);
  protected readonly step = signal<Step>('form');
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly transaction = signal<AdminTransactionDto | null>(null);
  private idempotencyKey: string | null = null;

  protected readonly form = new FormGroup({
    iban: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, ibanValidator],
    }),
    amount: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, moneyValidator(BRANCH_LIMITS)],
    }),
    title: new FormControl('', { nonNullable: true, validators: titleValidator }),
  });

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  protected readonly titleLength = computed(() => (this.value().title ?? '').trim().length);

  /** What goes to D8/D9, made when the confirmation opens. */
  protected readonly request = signal<BranchCashRequest | null>(null);

  /** Step heading, or the IBAN field on the form. */
  private readonly focusTarget = viewChild<ElementRef<HTMLElement>>('focusTarget');

  /** Deposit / Withdraw. The typed data stays: the teller may just have picked the wrong one. */
  protected switchKind(kind: BranchKind): void {
    this.kind.set(kind);
  }

  protected onIbanInput(input: HTMLInputElement): void {
    const { value, caret } = formatIbanInput(
      input.value,
      input.selectionStart ?? input.value.length,
    );
    if (value !== input.value) {
      this.form.controls.iban.setValue(value);
      input.setSelectionRange(caret, caret);
    }
  }

  /** 26 digits get the PL prefix, so the number is shown the way it will be sent. */
  protected onIbanBlur(): void {
    const control = this.form.controls.iban;
    if (control.value) {
      control.setValue(formatIbanInput(normalizeIban(control.value), 0).value);
    }
  }

  protected next(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      focusFirstInvalid(this.host.nativeElement);
      return;
    }
    const { iban, amount, title } = this.form.getRawValue();
    // No title when empty: the backend sets the default (ADR-0011).
    this.request.set({
      iban: normalizeIban(iban),
      amount: normalizeAmount(amount)!,
      ...(title.trim() ? { title: title.trim() } : {}),
    });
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
    const request = this.request();
    if (this.sending() || !request || !this.idempotencyKey) {
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    const send =
      this.kind() === 'deposit'
        ? this.api.branchDeposit(request, this.idempotencyKey)
        : this.api.branchWithdrawal(request, this.idempotencyKey);
    send.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (transaction) => {
        this.sending.set(false);
        this.transaction.set(transaction);
        this.go('result');
      },
      // Stay on the confirmation: "Confirm" again sends the same key.
      error: (problem: ProblemDetail) => {
        this.sending.set(false);
        this.error.set(errorMessage(problem.code));
      },
    });
  }

  /** The next customer: everything is cleared. */
  protected startOver(): void {
    this.transaction.set(null);
    this.request.set(null);
    this.idempotencyKey = null;
    this.form.reset();
    this.go('form');
  }

  protected ibanError(): string {
    const errors = this.form.controls.iban.errors ?? {};
    if (errors['required']) return 'Enter the account number.';
    return errors['iban'] === 'INVALID_CHECKSUM'
      ? 'This account number is not valid. Check the digits.'
      : 'A Polish account number: PL and 26 digits.';
  }

  protected amountError(): string {
    const errors = this.form.controls.amount.errors ?? {};
    if (errors['required']) return 'Enter an amount.';
    return errors['money'] ? amountErrorText(errors['money'] as MoneyError) : '';
  }

  protected titleError(): string {
    return this.form.controls.title.errors ? `At most ${TITLE_MAX} characters.` : '';
  }

  protected readonly customer = customerParty;
  protected readonly newBalance = balanceAfter;

  /** New step: the clicked button is gone, so move the focus there (docs/07 §11). */
  private go(step: Step): void {
    this.step.set(step);
    afterNextRender(() => this.focusTarget()?.nativeElement.focus(), { injector: this.injector });
  }
}
