import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FormControl } from '@angular/forms';
import { of, Subject, throwError } from 'rxjs';
import { AccountDto, ProblemDetail, TransactionDto } from '../../core/api/models';
import { MOCK_PRODUCTS, mockAccounts, resetMockBank } from '../../../testing/mock-bank';
import { AccountsApi } from '../../core/api/services/accounts-api';
import { PaymentsApi } from '../../core/api/services/payments-api';
import { formatMoney } from '../../shared/pipes';
import { formatIbanInput, titleValidator } from '../../shared/validators';
import { amountErrorText, recipientNameValidator, TransferPage } from './transfer-page';

resetMockBank();
const [PERSONAL, SAVINGS, BLOCKED] = mockAccounts().map((account) => ({ ...account }));
const UUID = /^[0-9a-f-]{36}$/;
/** A second active personal account with little money, for "not above the balance" (BR-11). */
const LOW: AccountDto = {
  ...PERSONAL,
  id: 'low-account',
  name: 'Pocket money',
  iban: 'PL61999000121000000000000009',
  balance: '120.00',
};

/** Another customer's account, with a correct checksum (docs/03 §8.1). */
const JAN_IBAN = 'PL18999000121000000000000002';

const problem = (
  code: string,
  status = 422,
  errors: ProblemDetail['errors'] = [],
): ProblemDetail => ({
  type: 'about:blank',
  title: code,
  status,
  detail: '',
  instance: '/api/v1/transfers',
  code,
  traceId: '',
  timestamp: '2026-11-29T12:00:00Z',
  errors,
});

const TRANSFER = {
  id: 'tx-1',
  reference: 'TB202611290000000050',
  type: 'OWN_TRANSFER',
  amount: '150.00',
  currency: 'PLN',
  title: 'Own transfer',
  sender: { name: 'Anna Nowak', iban: PERSONAL.iban, ownAccount: true },
  recipient: { name: 'Anna Nowak', iban: SAVINGS.iban, ownAccount: true },
} as TransactionDto;

const INTERNAL = {
  ...TRANSFER,
  id: 'tx-2',
  reference: 'TB202611290000000051',
  type: 'INTERNAL_TRANSFER',
  title: 'Funds transfer',
  recipient: { name: 'Jan Kowalski', iban: JAN_IBAN, ownAccount: false },
} as TransactionDto;

describe('TransferPage', () => {
  const list = vi.fn();
  const products = vi.fn();
  const transfer = vi.fn();
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  /** Most tests below are about "To my account"; the "someone else" ones pass '/transfer'. */
  const render = async (url = '/transfer?own=true') => {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, TransferPage);
    el = harness.routeNativeElement!;
    await settle();
  };
  const settle = async () => {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const text = () => el.textContent ?? '';
  const button = (label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(label),
    )!;
  const press = async (label: string) => {
    button(label).click();
    await settle();
  };
  const input = (name: string) =>
    el.querySelector<HTMLInputElement>(`input[formcontrolname=${name}]`)!;
  const type = async (name: string, value: string) => {
    input(name).value = value;
    input(name).dispatchEvent(new Event('input'));
    await settle();
  };
  const picker = (label: 'From' | 'To') =>
    el.querySelector(`mat-select[aria-labelledby~=${label.toLowerCase()}-label]`)!;
  const openList = async (label: 'From' | 'To') => {
    picker(label).querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await settle();
    return [...document.querySelectorAll<HTMLElement>('mat-option')];
  };
  const choose = async (label: 'From' | 'To', name: string) => {
    const options = await openList(label);
    options.find((o) => o.textContent?.includes(name))!.click();
    await settle();
  };
  /** Form filled → confirmation. */
  const toConfirm = async (amount = '150') => {
    await type('amount', amount);
    await press('Next');
  };

  beforeEach(() => {
    list.mockReset();
    list.mockReturnValue(of([PERSONAL, SAVINGS, BLOCKED]));
    products.mockReset();
    products.mockReturnValue(of(MOCK_PRODUCTS));
    transfer.mockReset();
    transfer.mockReturnValue(of(TRANSFER));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'transfer', component: TransferPage }]),
        { provide: AccountsApi, useValue: { list, products } },
        { provide: PaymentsApi, useValue: { transfer } },
      ],
    });
  });

  describe('form', () => {
    it('US-10 From is the first active account, To is my other one', async () => {
      await render();

      expect(el.querySelector('h1')?.textContent).toBe('Transfer');
      expect(picker('From').textContent).toContain(PERSONAL.name);
      expect(picker('From').textContent).toContain(formatMoney(PERSONAL.balance));
      expect(picker('To').textContent).toContain(SAVINGS.name);
    });

    it('a savings account in the picker is graphite, like its dashboard card', async () => {
      await render();
      expect(picker('From').classList).not.toContain('savings');
      expect(picker('To').classList).toContain('savings');
    });

    it('?from= starts from that account', async () => {
      await render(`/transfer?from=${SAVINGS.id}`);

      expect(picker('From').textContent).toContain(SAVINGS.name);
      expect(picker('To').textContent).toContain(PERSONAL.name);
    });

    it('?from= with a blocked or unknown account falls back to the first active one', async () => {
      await render(`/transfer?from=${BLOCKED.id}&own=true`);
      expect(picker('From').textContent).toContain(PERSONAL.name);
    });

    it('BR-12 blocked accounts are not in the From list', async () => {
      list.mockReturnValue(of([PERSONAL, SAVINGS, BLOCKED, LOW]));
      await render();

      const from = (await openList('From')).map((o) => o.textContent);
      expect(from).toHaveLength(3);
      expect(from.join()).not.toContain(BLOCKED.name);
    });

    it('BR-13 the To list has no From account and no blocked one', async () => {
      list.mockReturnValue(of([PERSONAL, SAVINGS, BLOCKED, LOW]));
      await render();

      const to = (await openList('To')).map((o) => o.textContent);
      expect(to).toHaveLength(2);
      expect(to.join()).not.toContain(PERSONAL.name);
      expect(to.join()).not.toContain(BLOCKED.name);
    });

    it('choosing the To account as From moves To to another account', async () => {
      await render();
      await choose('From', SAVINGS.name);

      expect(picker('From').textContent).toContain(SAVINGS.name);
      expect(picker('To').textContent).toContain(PERSONAL.name);
    });

    it('Swap changes From and To', async () => {
      await render();
      await press('swap_vert');

      expect(picker('From').textContent).toContain(SAVINGS.name);
      expect(picker('To').textContent).toContain(PERSONAL.name);
    });

    it('with fewer than two active accounts it offers to open one', async () => {
      list.mockReturnValue(of([PERSONAL, BLOCKED]));
      await render();

      expect(text()).toContain('you need two active accounts');
      expect(el.querySelector('a[href="/app/accounts/new"]')).not.toBeNull();
      expect(el.querySelector('form')).toBeNull();
    });

    it('a failed load shows the error and Try again loads again', async () => {
      list.mockReturnValueOnce(throwError(() => problem('INTERNAL_ERROR', 500)));
      await render();
      expect(el.querySelector('[role=alert]')).not.toBeNull();

      await press('Try again');
      expect(list).toHaveBeenCalledTimes(2);
      expect(el.querySelector('form')).not.toBeNull();
    });
  });

  describe('amount and title', () => {
    it.each([
      ['', 'Enter an amount.'],
      ['abc', 'Enter an amount, e.g. 150 or 150,50.'],
      ['0', 'The amount must be more than 0.'],
      ['10.555', 'At most 2 digits after the comma.'],
      ['1000000.01', `At most ${formatMoney('1000000')} at once.`],
    ])('BR-10 amount "%s" → "%s", nothing is sent', async (amount, message) => {
      list.mockReturnValue(of([{ ...PERSONAL, balance: '2000000.00' }, SAVINGS]));
      await render();
      await toConfirm(amount);

      expect(el.querySelector('mat-error')?.textContent).toContain(message);
      expect(text()).not.toContain('Check and confirm');
    });

    it.each(['0.01', '150,50', '1 000'])('amount "%s" is allowed', async (amount) => {
      await render();
      await toConfirm(amount);
      expect(text()).toContain('Check and confirm');
    });

    it('BR-11 not more than the balance; another From is checked again', async () => {
      list.mockReturnValue(of([LOW, PERSONAL, SAVINGS]));
      await render();
      await toConfirm('200');

      expect(el.querySelector('mat-error')?.textContent).toContain(
        `You have only ${formatMoney('120')}.`,
      );

      await choose('From', PERSONAL.name);
      expect(el.querySelector('mat-error')).toBeNull();
    });

    it('the Summary shows both balances after the transfer, "—" for a wrong amount', async () => {
      await render();
      const after = (id: string) => el.querySelector(`[data-testid=${id}]`)?.textContent?.trim();
      expect(after('from-after')).toBe('—');

      await type('amount', '150');
      expect(after('from-after')).toBe(formatMoney(String(Number(PERSONAL.balance) - 150)));
      expect(after('to-after')).toBe(formatMoney(String(Number(SAVINGS.balance) + 150)));

      await type('amount', '1,234');
      expect(after('to-after')).toBe('—');
    });

    it('the title placeholder is the default title, the field shows its length', async () => {
      await render();
      expect(input('title').placeholder).toBe('Own transfer');

      await type('title', '  Holiday  ');
      expect(text()).toContain('7 / 140');
    });

    it('BR-16 a title over 140 characters is not sent', async () => {
      await render();
      await type('title', 'x'.repeat(141));
      await toConfirm();

      expect(el.querySelector('mat-error')?.textContent).toContain('At most 140 characters.');
      expect(text()).not.toContain('Check and confirm');
    });
  });

  describe('confirm and result', () => {
    it('US-10 confirmation → T1 with a key → result with both new balances', async () => {
      await render();
      await toConfirm('150');

      expect(text()).toContain('Check and confirm');
      expect(text()).toContain(PERSONAL.name);
      expect(text()).toContain(SAVINGS.name);
      expect(text()).toContain('Own transfer'); // the title the backend will set
      expect(transfer).not.toHaveBeenCalled(); // nothing is sent before Confirm

      list.mockReturnValue(
        of([
          { ...PERSONAL, balance: '10270.51' },
          { ...SAVINGS, balance: '2150.00' },
        ]),
      );
      await press('Confirm');

      // No recipient name and no title: the backend sets both (BR-17, ADR-0011).
      expect(transfer).toHaveBeenCalledWith(
        { sourceAccountId: PERSONAL.id, targetIban: SAVINGS.iban, amount: '150.00' },
        expect.stringMatching(UUID),
      );
      expect(text()).toContain('Money moved');
      expect(text()).toContain('TB202611290000000050');
      expect(text()).toContain(`Now ${formatMoney('10270.51')}`);
      expect(text()).toContain(`Now ${formatMoney('2150.00')}`);
    });

    it('a title is sent trimmed', async () => {
      await render();
      await type('title', '  For the holiday ');
      await toConfirm();
      expect(text()).toContain('For the holiday');
      await press('Confirm');

      expect(transfer.mock.calls[0][0]).toEqual(
        expect.objectContaining({ title: 'For the holiday' }),
      );
    });

    it('after an error "Confirm" again sends the same key', async () => {
      await render();
      transfer.mockReturnValueOnce(throwError(() => problem('NETWORK_ERROR', 0)));
      await toConfirm();
      await press('Confirm');
      expect(el.querySelector('[role=alert]')?.textContent).toContain('Cannot reach the server');

      await press('Confirm');
      const [first, second] = transfer.mock.calls.map(([, key]) => key as string);
      expect(second).toBe(first);
      expect(text()).toContain('Money moved');
    });

    it('Back and Next again make a new key', async () => {
      await render();
      transfer.mockReturnValueOnce(throwError(() => problem('INTERNAL_ERROR', 500)));
      await toConfirm();
      await press('Confirm');
      await press('Back');
      await toConfirm('300');
      await press('Confirm');

      const [first, second] = transfer.mock.calls.map(([, key]) => key as string);
      expect(second).not.toBe(first);
    });

    it('US-10 a double click on Confirm sends one transfer', async () => {
      await render();
      transfer.mockReturnValue(new Subject());
      await toConfirm();
      await press('Confirm');
      button('Sending…').click();

      expect(transfer).toHaveBeenCalledTimes(1);
      expect(button('Sending…').disabled).toBe(true);
      expect(button('Back').disabled).toBe(true);
    });

    it.each([
      ['INSUFFICIENT_FUNDS', 'You do not have enough money on this account.'],
      ['SOURCE_ACCOUNT_UNAVAILABLE', 'This account cannot send money right now.'],
      ['RECIPIENT_ACCOUNT_UNAVAILABLE', 'The recipient account cannot receive money right now.'],
      ['SAME_ACCOUNT_TRANSFER', 'You cannot send money to the same account.'],
    ])('%s from the server is shown on the confirmation', async (code, message) => {
      await render();
      transfer.mockReturnValue(throwError(() => problem(code)));
      await toConfirm();
      await press('Confirm');

      expect(el.querySelector('[role=alert]')?.textContent).toContain(message);
      expect(button('Confirm').disabled).toBe(false);
    });

    it('if reading the accounts fails after the transfer, the result has no balances', async () => {
      await render();
      await toConfirm();
      list.mockReturnValue(throwError(() => problem('INTERNAL_ERROR', 500)));
      await press('Confirm');

      expect(text()).toContain('Money moved');
      expect(text()).toContain('TB202611290000000050');
      expect(text()).not.toContain('Now ');
    });

    it('"New transfer" goes back to an empty form with the same accounts', async () => {
      await render(`/transfer?from=${SAVINGS.id}`);
      await type('title', 'Back');
      await toConfirm();
      await press('Confirm');
      await press('New transfer');

      expect(input('amount').value).toBe('');
      expect(input('title').value).toBe('');
      expect(picker('From').textContent).toContain(SAVINGS.name);
      expect(el.querySelector('mat-error')).toBeNull();
    });
  });

  describe('to someone else', () => {
    const fillRecipient = async (name = 'Jan Kowalski', iban = JAN_IBAN) => {
      await type('recipientName', name);
      await type('iban', iban);
    };

    it('US-11 opens by default, with name and IBAN instead of the To list', async () => {
      await render('/transfer');

      expect(text()).toContain('Send money to another Trio Bank customer');
      expect(input('recipientName')).not.toBeNull();
      expect(input('iban')).not.toBeNull();
      expect(picker('To')).toBeNull();
      expect(input('title').placeholder).toBe('Funds transfer');
    });

    it('?from= with a savings account opens "To my account" (BR-14)', async () => {
      await render(`/transfer?from=${SAVINGS.id}`);
      expect(picker('To')).not.toBeNull();
      expect(picker('From').textContent).toContain(SAVINGS.name);
    });

    it('BR-14 a savings account is in the From list, but locked with the reason', async () => {
      await render('/transfer');
      const options = await openList('From');
      const savings = options.find((o) => o.textContent?.includes(SAVINGS.name))!;

      expect(savings.textContent).toContain('Only to your own accounts');
      expect(savings.getAttribute('aria-disabled')).toBe('true');
    });

    it('with only a savings account it explains why it cannot pay someone', async () => {
      list.mockReturnValue(of([SAVINGS, BLOCKED]));
      await render('/transfer');

      expect(text()).toContain('Savings accounts send money only to your own accounts');
      expect(el.querySelector('form')).toBeNull();
    });

    it('switching modes swaps the fields and keeps the amount', async () => {
      await render('/transfer');
      await type('amount', '50');
      [...el.querySelectorAll<HTMLButtonElement>('.hero-toggle button')]
        .find((b) => b.textContent?.includes('To my account'))!
        .click();
      await settle();

      expect(picker('To')).not.toBeNull();
      expect(input('iban')).toBeNull();
      expect(input('amount').value).toBe('50');
    });

    it.each([
      ['', 'Enter the account number of the recipient.'],
      ['PL12 3456', 'A Polish account number is PL and 26 digits.'],
      ['PL18 9990 0012 1000 0000 0000 0003', 'This number has a typo: check the digits.'],
      [PERSONAL.iban, 'This is the account you send from.'],
    ])('the IBAN "%s" → "%s", nothing is sent', async (iban, message) => {
      await render('/transfer');
      await fillRecipient('Jan Kowalski', iban);
      await toConfirm();

      expect(text()).toContain(message);
      expect(text()).not.toContain('Check and confirm');
    });

    it('BR-17 the recipient name is required and at most 140 characters', async () => {
      await render('/transfer');
      await fillRecipient('   ');
      await toConfirm();
      expect(text()).toContain('Enter the name of the recipient.');
      // #291: the focus goes to the field with the error, and it has the asterisk.
      expect(document.activeElement).toBe(input('recipientName'));
      expect(input('recipientName').required).toBe(true);

      await type('recipientName', 'x'.repeat(141));
      expect(text()).toContain('At most 140 characters.');
    });

    it('the IBAN is grouped by 4 while typing, in capitals', async () => {
      await render('/transfer');
      await type('iban', 'pl18999000121000');
      expect(input('iban').value).toBe('PL18 9990 0012 1000');
    });

    it('26 digits get "PL" in front when leaving the field', async () => {
      await render('/transfer');
      await type('iban', JAN_IBAN.slice(2));
      input('iban').dispatchEvent(new Event('blur'));
      await settle();

      expect(input('iban').value).toBe('PL18 9990 0012 1000 0000 0000 0002');
    });

    it('TC-23 confirmation → T1 with the name and the IBAN without spaces → "Money sent"', async () => {
      transfer.mockReturnValue(of(INTERNAL));
      await render('/transfer');
      await fillRecipient('  Jan Kowalski ');
      await toConfirm('150');

      expect(text()).toContain('Jan Kowalski');
      expect(text()).toContain('PL18 9990 0012 1000 0000 0000 0002');
      expect(text()).toContain('Funds transfer');
      await press('Confirm');

      expect(transfer).toHaveBeenCalledWith(
        {
          sourceAccountId: PERSONAL.id,
          targetIban: JAN_IBAN,
          recipientName: 'Jan Kowalski',
          amount: '150.00',
        },
        expect.stringMatching(UUID),
      );
      expect(text()).toContain('Money sent');
      expect(text()).toContain('TB202611290000000051');
      expect(
        [...el.querySelectorAll('a')]
          .find((a) => a.textContent?.includes('See details'))
          ?.getAttribute('href'),
      ).toBe('/app/transactions/tx-2');
    });

    it('the Summary shows only my balance after, not the recipient one', async () => {
      await render('/transfer');
      await type('amount', '150');

      expect(el.querySelector('[data-testid=from-after]')?.textContent?.trim()).toBe(
        formatMoney(String(Number(PERSONAL.balance) - 150)),
      );
      expect(el.querySelector('[data-testid=to-after]')).toBeNull();
    });

    it.each([
      ['TC-27', 'RECIPIENT_ACCOUNT_NOT_FOUND', 'No Trio Bank account exists with this number.'],
      [
        'TC-26',
        'EXTERNAL_TRANSFER_NOT_SUPPORTED',
        'Transfers to other banks are not available yet.',
      ],
      [
        'TC-28',
        'RECIPIENT_ACCOUNT_UNAVAILABLE',
        'The recipient account cannot receive money right now.',
      ],
    ])('%s %s goes back to the form, under the IBAN field', async (_, code, message) => {
      await render('/transfer');
      transfer.mockReturnValue(throwError(() => problem(code)));
      await fillRecipient();
      await toConfirm();
      await press('Confirm');

      expect(text()).not.toContain('Check and confirm');
      expect(el.querySelector('mat-error')?.textContent).toContain(message);
      expect(document.activeElement).toBe(input('iban'));
    });

    it('a new IBAN clears the server error, and the next send has a new key', async () => {
      await render('/transfer');
      transfer.mockReturnValueOnce(throwError(() => problem('RECIPIENT_ACCOUNT_NOT_FOUND')));
      transfer.mockReturnValueOnce(of(INTERNAL));
      await fillRecipient();
      await toConfirm();
      await press('Confirm');

      await type('iban', 'PL88999000121000000000000003'); // the user fixed a digit
      expect(el.querySelector('mat-error')).toBeNull();
      await press('Next');
      await press('Confirm');

      const [first, second] = transfer.mock.calls.map(([, key]) => key as string);
      expect(second).not.toBe(first);
      expect(text()).toContain('Money sent');
    });

    it('TC-29 field errors of a 400 are shown under their fields', async () => {
      await render('/transfer');
      transfer.mockReturnValue(
        throwError(() =>
          problem('VALIDATION_ERROR', 400, [
            { field: 'recipientName', code: 'TOO_LONG', message: '' },
          ]),
        ),
      );
      await fillRecipient();
      await toConfirm();
      await press('Confirm');

      expect(el.querySelector('mat-error')?.textContent).toContain('Too long.');
    });

    it.each([
      ['TC-24', 'INSUFFICIENT_FUNDS', 'You do not have enough money on this account.'],
      [
        'TC-25',
        'TRANSFER_POLICY_VIOLATION',
        'From this account you can only send money to your own accounts.',
      ],
    ])('%s %s stays a banner on the confirmation', async (_, code, message) => {
      await render('/transfer');
      transfer.mockReturnValue(throwError(() => problem(code)));
      await fillRecipient();
      await toConfirm();
      await press('Confirm');

      expect(text()).toContain('Check and confirm');
      expect(el.querySelector('[role=alert]')?.textContent).toContain(message);
    });

    it('the mode switch is locked on the confirmation', async () => {
      await render('/transfer');
      await fillRecipient();
      await toConfirm();

      const toggles = [...el.querySelectorAll<HTMLButtonElement>('.hero-toggle button')];
      expect(toggles.every((b) => b.disabled)).toBe(true);
    });
  });
});

describe('transfer rules', () => {
  it('BR-17 recipient name: required, 140 after trimming is the limit', () => {
    const name = (value: string) =>
      recipientNameValidator(new FormControl(value, { nonNullable: true }));
    expect(name('  ')).toEqual({ required: true });
    expect(name(` ${'x'.repeat(140)} `)).toBeNull();
    expect(name('x'.repeat(141))).not.toBeNull();
  });

  it.each([
    ['pl1899', 6, 'PL18 99', 7],
    ['PL18 9990 0012', 14, 'PL18 9990 0012', 14],
    ['PL18 99X90', 8, 'PL18 99X9 0', 8], // typed in the middle: the caret stays after the X
    ['PL189990', 4, 'PL18 9990', 4], // after a full group the caret stays before the space
  ])('formatIbanInput(%s, %i) → %s, caret %i', (raw, caret, value, newCaret) => {
    expect(formatIbanInput(raw, caret)).toEqual({ value, caret: newCaret });
  });

  it('BR-16 title: empty is fine, 140 after trimming is the limit', () => {
    expect(titleValidator(new FormControl('', { nonNullable: true }))).toBeNull();
    expect(
      titleValidator(new FormControl(` ${'x'.repeat(140)} `, { nonNullable: true })),
    ).toBeNull();
    expect(titleValidator(new FormControl('x'.repeat(141), { nonNullable: true }))).toEqual({
      maxlength: { requiredLength: 140, actualLength: 141 },
    });
  });

  it('every amount error has a text', () => {
    for (const error of [
      'INVALID_FORMAT',
      'TOO_MANY_DECIMALS',
      'NOT_POSITIVE',
      'ABOVE_MAX',
    ] as const) {
      expect(amountErrorText(error)).not.toBe('');
    }
  });
});
