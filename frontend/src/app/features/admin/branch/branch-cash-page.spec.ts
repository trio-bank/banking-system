import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, throwError } from 'rxjs';
import { AdminTransactionDto, BranchCashRequest, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { formatMoney } from '../../../shared/pipes';
import { amountErrorText, balanceAfter, BranchCashPage, customerParty } from './branch-cash-page';

const IBAN = 'PL45999000121000000000000001';
const UUID = /^[0-9a-f-]{36}$/;
const customer = {
  name: 'Anna Nowak',
  iban: IBAN,
  ownAccount: false,
  accountId: 'a-1',
  systemCode: null,
};
const bankCash = {
  name: 'Bank cash',
  iban: 'PL25999000129000000000000001',
  ownAccount: false,
  accountId: 'cash',
  systemCode: 'BANK_CASH' as const,
};

const transaction = (kind: 'deposit' | 'withdrawal'): AdminTransactionDto => ({
  id: 't-1',
  reference: 'TB202612130000000001',
  type: kind === 'deposit' ? 'CASH_DEPOSIT' : 'CASH_WITHDRAWAL',
  status: 'COMPLETED',
  channel: 'BRANCH',
  amount: '1250.50',
  currency: 'PLN',
  title: kind === 'deposit' ? 'Branch cash deposit' : 'Branch cash withdrawal',
  sender: kind === 'deposit' ? bankCash : customer,
  recipient: kind === 'deposit' ? customer : bankCash,
  initiatedBy: { userId: 'u-admin', email: 'admin@triobank.local', role: 'ADMIN' },
  entries: [
    {
      id: 'e-1',
      accountId: 'a-1',
      iban: IBAN,
      direction: 'CREDIT',
      amount: '1250.50',
      balanceAfter: '3250.50',
    },
    {
      id: 'e-2',
      accountId: 'cash',
      iban: bankCash.iban,
      direction: 'DEBIT',
      amount: '1250.50',
      balanceAfter: '-1250.50',
    },
  ],
  createdAt: '2026-12-13T10:00:00Z',
  bookedAt: '2026-12-13T10:00:00Z',
});

describe('BranchCashPage', () => {
  let fixture: ComponentFixture<BranchCashPage>;
  let el: HTMLElement;
  let answer: Subject<AdminTransactionDto>;
  const api = {
    branchDeposit: vi.fn<(r: BranchCashRequest, key: string) => Subject<AdminTransactionDto>>(),
    branchWithdrawal: vi.fn<(r: BranchCashRequest, key: string) => Subject<AdminTransactionDto>>(),
  };

  beforeEach(async () => {
    answer = new Subject<AdminTransactionDto>();
    api.branchDeposit.mockReset().mockReturnValue(answer);
    api.branchWithdrawal.mockReset().mockReturnValue(answer);
    TestBed.configureTestingModule({
      imports: [BranchCashPage],
      providers: [provideRouter([]), { provide: AdminApi, useValue: api }],
    });
    fixture = TestBed.createComponent(BranchCashPage);
    el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  const input = (name: string) =>
    el.querySelector<HTMLInputElement>(`input[formcontrolname="${name}"]`)!;
  const button = (text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.trim().startsWith(text),
    );
  // Not \s: money is formatted with non-breaking spaces, those must stay.
  const text = () => el.textContent?.replace(/[ \n]+/g, ' ') ?? '';

  async function type(name: string, value: string) {
    const field = input(name);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  }

  async function click(label: string) {
    button(label)!.click();
    await fixture.whenStable();
  }

  async function fillAndNext(iban = IBAN, amount = '1250,5', title = '') {
    await type('iban', iban);
    await type('amount', amount);
    await type('title', title);
    await click('Next');
  }

  it('shows the form for a deposit first', () => {
    expect(el.querySelector('h1')?.textContent).toBe('Branch cash');
    expect(text()).toContain('Branch cash deposit');
    expect(text()).toContain(`From ${formatMoney('0.01')} to ${formatMoney('100000.00')}`);
  });

  it('does not go on with empty or wrong fields', async () => {
    await click('Next');
    expect(text()).toContain('Enter the account number.');
    expect(text()).toContain('Enter an amount.');

    await fillAndNext('PL45999000121000000000000002', '100000.01');
    expect(text()).toContain('This account number is not valid.');
    expect(text()).toContain(amountErrorText('ABOVE_MAX'));
    expect(el.querySelector('h2')?.textContent).not.toBe('Check and confirm');
  });

  it('formats the IBAN in groups of 4 and adds PL to 26 digits', async () => {
    await type('iban', IBAN.slice(2).toLowerCase());
    expect(input('iban').value).toBe('PL45 9990 0012 1000 0000 0000 0001');
  });

  it.each([
    ['0.01', null],
    ['100000', null],
    ['0', 'NOT_POSITIVE'],
    ['12.345', 'TOO_MANY_DECIMALS'],
    ['abc', 'INVALID_FORMAT'],
  ])('amount %s → %s (any amount 0.01–100 000, US-20)', async (amount, error) => {
    await type('amount', amount);
    const errors = fixture.componentInstance['form'].controls.amount.errors;
    expect(errors?.['money'] ?? null).toBe(error);
  });

  it('confirms a deposit: sends D8 once with a key, then shows the result', async () => {
    await fillAndNext(IBAN, '1 250,5', '  Rent for December  ');
    expect(text()).toContain('Check and confirm');
    expect(text()).toContain('PL45 9990 0012 1000 0000 0000 0001');

    await click('Confirm');
    await click('Depositing'); // a second click while sending does nothing
    expect(api.branchDeposit).toHaveBeenCalledOnce();
    const [request, key] = api.branchDeposit.mock.calls[0];
    expect(request).toEqual({ iban: IBAN, amount: '1250.50', title: 'Rent for December' });
    expect(key).toMatch(UUID);

    answer.next(transaction('deposit'));
    await fixture.whenStable();
    expect(text()).toContain('Cash deposited');
    expect(text()).toContain('Anna Nowak');
    expect(text()).toContain(formatMoney('3250.50'));
    expect(text()).toContain('TB202612130000000001');
  });

  it('withdraws with D9 and leaves the title out when it is empty', async () => {
    button('Withdraw')!.click();
    await fixture.whenStable();
    await fillAndNext(IBAN, '10');
    expect(text()).toContain('Branch cash withdrawal');

    await click('Confirm');
    expect(api.branchDeposit).not.toHaveBeenCalled();
    expect(api.branchWithdrawal.mock.calls[0][0]).toEqual({ iban: IBAN, amount: '10.00' });
  });

  it('after an error stays on the confirmation and retries with the same key', async () => {
    const problem = { code: 'INSUFFICIENT_FUNDS' } as ProblemDetail;
    api.branchDeposit.mockReturnValueOnce(throwError(() => problem) as never);
    await fillAndNext();
    await click('Confirm');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'You do not have enough money on this account.',
    );

    await click('Confirm');
    const [first, second] = api.branchDeposit.mock.calls.map(([, key]) => key);
    expect(second).toBe(first);
  });

  it('Back makes a new key for the next confirmation', async () => {
    await fillAndNext();
    await click('Back');
    expect(input('amount').value).toBe('1250,5'); // the data stays
    await click('Next');
    await click('Confirm');
    await click('Back'); // disabled while sending: no effect
    answer.error({ code: 'INTERNAL_ERROR' });
    await fixture.whenStable();
    await click('Back');
    await click('Next');
    await click('Confirm');
    const [first, second] = api.branchDeposit.mock.calls.map(([, key]) => key);
    expect(second).not.toBe(first);
  });

  it('New operation clears the form', async () => {
    await fillAndNext();
    await click('Confirm');
    answer.next(transaction('deposit'));
    await fixture.whenStable();
    await click('New operation');
    expect(input('iban').value).toBe('');
    expect(input('amount').value).toBe('');
  });
});

describe('branch result helpers', () => {
  it('takes the customer side and its balance from the entries', () => {
    const deposit = transaction('deposit');
    const withdrawal = transaction('withdrawal');
    expect(customerParty(deposit).name).toBe('Anna Nowak');
    expect(customerParty(withdrawal).name).toBe('Anna Nowak');
    expect(balanceAfter(deposit)).toBe('3250.50');
    expect(balanceAfter({ ...deposit, entries: [] })).toBeNull();
  });
});
