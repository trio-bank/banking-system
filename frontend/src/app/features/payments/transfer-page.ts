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
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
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
import { errorMessage, fieldErrorMessage } from '../../core/errors/error-messages';
import { PageHero } from '../../shared/components/page-hero/page-hero';
import { formatMoney, IbanPipe, MoneyPipe } from '../../shared/pipes';
import {
  fromGrosze,
  grosze,
  ibanValidator,
  MoneyError,
  moneyValidator,
  normalizeAmount,
  normalizeIban,
} from '../../shared/validators';

export type TransferMode = 'own' | 'other';
type Step = 'form' | 'confirm' | 'result';
type FieldName = 'recipientName' | 'iban' | 'amount' | 'title';

export const TITLE_MAX = 140; // BR-16
export const RECIPIENT_NAME_MAX = 140; // BR-17
/** Only placeholders: without a title the backend sets these itself (ADR-0011). */
export const DEFAULT_TITLES: Record<TransferMode, string> = {
  own: 'Own transfer',
  other: 'Funds transfer',
};

/**
 * T1 codes about the recipient's account: shown under the IBAN field, so the user can fix
 * the number right there. Other codes stay a banner on the confirmation.
 */
const IBAN_ERROR_CODES = [
  'RECIPIENT_ACCOUNT_NOT_FOUND',
  'RECIPIENT_ACCOUNT_UNAVAILABLE',
  'EXTERNAL_TRANSFER_NOT_SUPPORTED',
  'SAME_ACCOUNT_TRANSFER',
];

/** Backend field names (errors[].field of a 400) → our form controls. */
const SERVER_FIELDS: Record<string, FieldName> = {
  recipientName: 'recipientName',
  targetIban: 'iban',
  amount: 'amount',
  title: 'title',
};

/** Up to `max` characters after trimming, like the backend counts (BR-16, BR-17). */
function trimmedMax(max: number) {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const length = control.value.trim().length;
    return length > max ? { maxlength: { requiredLength: max, actualLength: length } } : null;
  };
}

/** BR-16: optional, but at most 140 characters after trimming. */
export const titleValidator = trimmedMax(TITLE_MAX);

/** BR-17: required for someone else, 1–140 characters after trimming. */
export function recipientNameValidator(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim() ? trimmedMax(RECIPIENT_NAME_MAX)(control) : { required: true };
}

/**
 * The IBAN as the user types it, in groups of 4. The caret stays after the same character,
 * so typing or deleting in the middle doesn't jump to the end.
 */
export function formatIbanInput(raw: string, caret: number): { value: string; caret: number } {
  const before = raw.slice(0, caret).replace(/\s/g, '').length;
  const compact = raw.replace(/\s/g, '').toUpperCase().slice(0, 34); // the longest IBAN
  const value = compact.match(/.{1,4}/g)?.join(' ') ?? '';
  return { value, caret: before === 0 ? 0 : before + Math.floor((before - 1) / 4) };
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
 * Transfer (US-10, US-11): form → confirmation → result (docs/07 §4, §10).
 * "To my account" picks both accounts from lists; "To someone else" takes a name and an IBAN.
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
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  /** ?from=<accountId>: "Transfer" on account details starts from that account. */
  private readonly fromId = this.query.get('from');

  protected readonly titleMax = TITLE_MAX;
  protected readonly nameMax = RECIPIENT_NAME_MAX;

  protected readonly accounts = signal<AccountDto[] | null>(null);
  /** BR-14: codes of products whose accounts may send only to the same customer. */
  private readonly ownOnlyProducts = signal<ReadonlySet<string>>(new Set());
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly mode = signal<TransferMode>('other');

  protected readonly step = signal<Step>('form');
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly transaction = signal<TransactionDto | null>(null);
  /** False if reading the accounts again after the transfer failed: no new balances then. */
  protected readonly balancesFresh = signal(false);
  private idempotencyKey: string | null = null;
  /**
   * Field errors from the server, with the value they were about. Kept as a validator, so
   * they survive the form being drawn again and go away once the user changes the value.
   */
  private readonly serverErrors: Partial<Record<FieldName, { value: string; message: string }>> =
    {};

  /** BR-12: only active accounts can send and receive. */
  protected readonly active = computed(
    () => this.accounts()?.filter((a) => a.status === 'ACTIVE') ?? [],
  );
  /** Accounts that may send in this mode: savings can't pay someone else (BR-14). */
  protected readonly senders = computed(() =>
    this.mode() === 'own' ? this.active() : this.active().filter((a) => !this.ownOnly(a)),
  );
  /** Why the form can't be shown in this mode, or null. */
  protected readonly emptyReason = computed((): string | null => {
    if (this.mode() === 'own') {
      return this.active().length >= 2
        ? null
        : 'To move money between your accounts, you need two active accounts.';
    }
    if (this.senders().length > 0) {
      return null;
    }
    return this.active().length > 0
      ? 'Savings accounts send money only to your own accounts. To pay someone, you need a personal account.'
      : 'You need an active personal account to send money.';
  });
  protected readonly titlePlaceholder = computed(() => DEFAULT_TITLES[this.mode()]);

  protected readonly form = new FormGroup({
    sourceId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    targetId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    recipientName: new FormControl('', {
      nonNullable: true,
      validators: [recipientNameValidator, this.fromServer('recipientName')],
    }),
    iban: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        ibanValidator,
        (c: AbstractControl) => this.notSource(c),
        this.fromServer('iban'),
      ],
    }),
    amount: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        moneyValidator(), // BR-10: > 0, 2 decimals, up to 1 000 000
        (c: AbstractControl) => this.checkBalance(c),
        this.fromServer('amount'),
      ],
    }),
    title: new FormControl('', {
      nonNullable: true,
      validators: [titleValidator, this.fromServer('title')],
    }),
  });

  // getRawValue: the fields of the other mode are disabled, and value leaves them out.
  private readonly value = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );
  protected readonly source = computed(() => this.byId(this.value().sourceId));
  protected readonly target = computed(() => this.byId(this.value().targetId));
  /** BR-13: the source itself is not in the target list. */
  protected readonly targets = computed(() =>
    this.active().filter((a) => a.id !== this.value().sourceId),
  );
  protected readonly amount = computed(() => normalizeAmount(this.value().amount) ?? '');
  protected readonly titleLength = computed(() => this.value().title.trim().length);
  protected readonly nameLength = computed(() => this.value().recipientName.trim().length);
  /** Who gets the money, as it will be sent. */
  protected readonly recipient = computed(() =>
    this.mode() === 'own'
      ? { name: this.target()?.name ?? '', iban: this.target()?.iban ?? '' }
      : { name: this.value().recipientName.trim(), iban: normalizeIban(this.value().iban) },
  );

  /** Balances if the transfer goes through; null while the amount is empty or wrong. */
  protected readonly preview = computed((): { from: Money; to: Money | null } | null => {
    const from = this.source();
    const amount = this.amount();
    if (!from || !amount || this.form.controls.amount.invalid) {
      return null;
    }
    const to = this.mode() === 'own' ? this.target() : null;
    return {
      from: fromGrosze(grosze(from.balance) - grosze(amount)),
      // Someone else's balance is not mine to see.
      to: to ? fromGrosze(grosze(to.balance) + grosze(amount)) : null,
    };
  });

  private readonly focusTarget = viewChild<ElementRef<HTMLElement>>('focusTarget');
  private readonly ibanInput = viewChild<ElementRef<HTMLInputElement>>('ibanInput');

  constructor() {
    // A new source: the target can't be the same account, and the balance limit changes.
    this.form.controls.sourceId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.keepTargetValid();
        this.form.controls.amount.updateValueAndValidity();
        this.form.controls.iban.updateValueAndValidity();
      });
    this.applyMode();
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    forkJoin([this.accountsApi.list(), this.accountsApi.products()])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([accounts, products]) => {
          const ownOnly = products.filter((p) => p.outgoingTransferPolicy === 'OWN_ACCOUNTS_ONLY');
          this.ownOnlyProducts.set(new Set(ownOnly.map((p) => p.code)));
          this.accounts.set(accounts);
          this.loading.set(false);
          this.setMode(this.startMode());
        },
        error: (problem: ProblemDetail) => {
          this.loadError.set(errorMessage(problem.code));
          this.loading.set(false);
        },
      });
  }

  protected setMode(mode: TransferMode): void {
    this.mode.set(mode);
    this.error.set(null);
    this.applyMode();
    this.pickDefaults();
  }

  /** Swaps From and To: handy for "back to savings". */
  protected swap(): void {
    const { sourceId, targetId } = this.form.getRawValue();
    this.form.patchValue({ targetId: sourceId, sourceId: targetId });
  }

  /** Groups of 4 while typing (docs/07 §6). */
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

  /** On leaving the field: 26 digits get "PL" in front. */
  protected onIbanBlur(): void {
    const control = this.form.controls.iban;
    if (control.value) {
      control.setValue(formatIbanInput(normalizeIban(control.value), 0).value);
    }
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
    const to = this.recipient();
    if (this.sending() || !from || !to.iban || !this.idempotencyKey) {
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    const title = this.form.controls.title.value.trim();
    // Own accounts: no recipient name, the backend uses mine (BR-17).
    // No title when empty: the backend sets the default (ADR-0011).
    const request: TransferRequest = {
      sourceAccountId: from.id,
      targetIban: to.iban,
      amount: this.amount(),
      ...(this.mode() === 'other' ? { recipientName: to.name } : {}),
      ...(title ? { title } : {}),
    };
    this.payments
      .transfer(request, this.idempotencyKey)
      .pipe(
        // The answer has no balances, so read my accounts again (one C1 call). If only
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
        error: (problem: ProblemDetail) => {
          this.sending.set(false);
          if (!this.showOnForm(problem)) {
            // Stay on the confirmation: "Confirm" again sends the same key.
            this.error.set(errorMessage(problem.code));
          }
        },
      });
  }

  /** Back to the form with the same accounts; amount, title and recipient are cleared. */
  protected startOver(): void {
    this.transaction.set(null);
    this.form.patchValue({ amount: '', title: '', recipientName: '', iban: '' });
    this.form.markAsUntouched();
    this.pickDefaults(); // an account may have been blocked meanwhile
    this.go('form');
  }

  protected amountError(): string {
    const errors = this.form.controls.amount.errors ?? {};
    if (errors['server']) return errors['server'] as string;
    if (errors['required']) return 'Enter an amount.';
    if (errors['money']) return amountErrorText(errors['money'] as MoneyError);
    if (errors['balance']) return `You have only ${formatMoney(errors['balance'] as Money)}.`;
    return '';
  }

  protected ibanError(): string {
    const errors = this.form.controls.iban.errors ?? {};
    if (errors['server']) return errors['server'] as string;
    if (errors['required']) return 'Enter the account number of the recipient.';
    if (errors['iban'] === 'INVALID_FORMAT') return 'A Polish account number is PL and 26 digits.';
    if (errors['iban']) return 'This number has a typo: check the digits.';
    if (errors['same']) return 'This is the account you send from.';
    return '';
  }

  protected nameError(): string {
    const errors = this.form.controls.recipientName.errors ?? {};
    if (errors['server']) return errors['server'] as string;
    if (errors['required']) return 'Enter the name of the recipient.';
    return `At most ${RECIPIENT_NAME_MAX} characters.`;
  }

  protected titleError(): string {
    const errors = this.form.controls.title.errors ?? {};
    return (errors['server'] as string | undefined) ?? `At most ${TITLE_MAX} characters.`;
  }

  /** BR-14: a savings account sends only to the same customer's accounts. */
  protected ownOnly(account: AccountDto): boolean {
    return this.ownOnlyProducts().has(account.productCode);
  }

  /**
   * ?own=true, or a savings account in ?from, opens "To my account".
   * Else "To someone else": paying someone is the usual case.
   */
  private startMode(): TransferMode {
    if (this.query.get('own') === 'true') {
      return 'own';
    }
    const from = this.active().find((a) => a.id === this.fromId);
    return from && this.ownOnly(from) ? 'own' : 'other';
  }

  /** Only the fields of the current mode are checked and sent. */
  private applyMode(): void {
    const own = this.mode() === 'own';
    const { targetId, recipientName, iban } = this.form.controls;
    for (const control of own ? [recipientName, iban] : [targetId]) {
      control.disable({ emitEvent: false });
    }
    for (const control of own ? [targetId] : [recipientName, iban]) {
      control.enable({ emitEvent: false });
    }
    this.form.updateValueAndValidity();
  }

  /**
   * A T1 error that belongs to a field, e.g. a wrong IBAN: back to the form with the text
   * under that field. Returns false if it doesn't belong to any field.
   */
  private showOnForm(problem: ProblemDetail): boolean {
    const fieldErrors = (problem.errors ?? [])
      .map((e) => ({ control: SERVER_FIELDS[e.field], message: fieldErrorMessage(e.code) }))
      .filter((e) => e.control && this.form.controls[e.control].enabled);
    if (IBAN_ERROR_CODES.includes(problem.code) && this.mode() === 'other') {
      fieldErrors.push({ control: 'iban', message: errorMessage(problem.code) });
    }
    if (fieldErrors.length === 0) {
      return false;
    }
    for (const { control, message } of fieldErrors) {
      this.serverErrors[control] = { value: this.form.controls[control].value, message };
      this.form.controls[control].updateValueAndValidity();
      this.form.controls[control].markAsTouched();
    }
    this.back();
    return true;
  }

  private fromServer(name: FieldName) {
    return (control: AbstractControl): ValidationErrors | null => {
      // Runs once while the form is made, before the field below is set.
      const error = this.serverErrors?.[name];
      return error && error.value === control.value ? { server: error.message } : null;
    };
  }

  private byId(id: string): AccountDto | null {
    return this.active().find((a) => a.id === id) ?? null;
  }

  /** Source: ?from if it can send in this mode, else the first one that can. Then a target. */
  private pickDefaults(): void {
    const ids = this.senders().map((a) => a.id);
    const source = this.form.controls.sourceId;
    if (!ids.includes(source.value)) {
      const wanted = this.fromId && ids.includes(this.fromId) ? this.fromId : ids[0];
      source.setValue(wanted ?? '', { emitEvent: false });
    }
    this.keepTargetValid();
    this.form.controls.amount.updateValueAndValidity();
    this.form.controls.iban.updateValueAndValidity();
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

  /** BR-13 before sending: not the IBAN of the account I send from. */
  private notSource(control: AbstractControl): ValidationErrors | null {
    const sourceId: string | undefined = this.form?.controls.sourceId.value;
    const account = this.active().find((a) => a.id === sourceId);
    const iban = normalizeIban((control.value as string | null) ?? '');
    return account && iban === account.iban ? { same: true } : null;
  }

  /** New step: the clicked button is gone, so move the focus there (docs/07 §11). */
  private go(step: Step): void {
    this.step.set(step);
    afterNextRender(
      () => {
        // Back from a server error about the IBAN: straight to that field.
        const iban = this.form.controls.iban;
        const field = step === 'form' && iban.hasError('server') ? this.ibanInput() : undefined;
        (field ?? this.focusTarget())?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
