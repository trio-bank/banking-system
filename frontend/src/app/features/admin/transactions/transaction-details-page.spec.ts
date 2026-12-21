import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { AdminTransactionDto, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { formatMoney } from '../../../shared/pipes';
import {
  entryName,
  entrySign,
  shortIban,
  initiatedByText,
  TransactionDetailsPage,
} from './transaction-details-page';
import { TransactionSearchPage } from './transaction-search-page';

const IBAN = 'PL45999000121000000000000001';
const CASH_IBAN = 'PL25999000129000000000000001';

const deposit = (extra: Partial<AdminTransactionDto> = {}): AdminTransactionDto => ({
  id: 't-1',
  reference: 'TB202612130000000041',
  type: 'CASH_DEPOSIT',
  status: 'COMPLETED',
  channel: 'BRANCH',
  amount: '1250.50',
  currency: 'PLN',
  title: 'Branch cash deposit',
  sender: {
    name: 'Bank cash',
    iban: CASH_IBAN,
    ownAccount: false,
    accountId: 'cash',
    systemCode: 'BANK_CASH',
  },
  recipient: {
    name: 'Anna Nowak',
    iban: IBAN,
    ownAccount: false,
    accountId: 'a-1',
    systemCode: null,
  },
  initiatedBy: { userId: 'u-admin', email: 'admin@triobank.local', role: 'ADMIN' },
  entries: [
    {
      id: 'e-1',
      accountId: 'cash',
      iban: CASH_IBAN,
      direction: 'DEBIT',
      amount: '1250.50',
      balanceAfter: '-1250.50',
    },
    {
      id: 'e-2',
      accountId: 'a-1',
      iban: IBAN,
      direction: 'CREDIT',
      amount: '1250.50',
      balanceAfter: '3250.50',
    },
  ],
  createdAt: '2026-12-13T10:00:00Z',
  bookedAt: '2026-12-13T10:00:00Z',
  ...extra,
});

describe('transaction details helpers', () => {
  it('names an entry by the party with the same account', () => {
    const t = deposit();
    expect(entryName(t, t.entries[0])).toBe('Bank cash');
    expect(entryName(t, t.entries[1])).toBe('Anna Nowak');
    expect(entryName(t, { ...t.entries[1], accountId: 'other' })).toBe('');
  });

  it('shortens an IBAN for the phone', () => {
    expect(shortIban(CASH_IBAN)).toBe('PL25 9990 … 0001');
    expect(shortIban('')).toBe('');
  });

  it('debit is minus, credit is plus (phone cards)', () => {
    const [debit, credit] = deposit().entries;
    expect(entrySign(debit)).toBe('OUTGOING');
    expect(entrySign(credit)).toBe('INCOMING');
  });

  it('says who started it', () => {
    expect(initiatedByText(deposit())).toBe('admin@triobank.local (Admin)');
    expect(initiatedByText(deposit({ initiatedBy: null }))).toBe('System');
  });
});

describe('TransactionDetailsPage', () => {
  let harness: RouterTestingHarness;
  const get = vi.fn<(id: string) => Observable<AdminTransactionDto>>();

  beforeEach(async () => {
    get.mockReset().mockReturnValue(of(deposit()));
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'admin/transactions', component: TransactionSearchPage },
            { path: 'admin/transactions/:transactionId', component: TransactionDetailsPage },
          ],
          withComponentInputBinding(),
        ),
        { provide: AdminApi, useValue: { getTransaction: get, searchTransactions: () => of() } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  const el = () => harness.routeNativeElement!;
  const text = () => el().textContent?.replace(/[ \n]+/g, ' ') ?? '';

  it('shows the transaction and both ledger entries', async () => {
    await harness.navigateByUrl('/admin/transactions/t-1');
    expect(get).toHaveBeenCalledWith('t-1');
    expect(el().querySelector('h1')?.textContent).toBe('Cash deposit');
    expect(text()).toContain('TB202612130000000041');
    expect(text()).toContain('admin@triobank.local (Admin)');
    expect(text()).toContain('Bank account'); // Bank cash is the bank's own

    const rows = el().querySelectorAll('.entries tr.mat-mdc-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Debit');
    expect(rows[0].textContent).toContain(formatMoney('-1250.50'));
    expect(rows[1].textContent).toContain('Anna Nowak');
    expect(rows[1].textContent).toContain('Credit');
    expect(rows[1].textContent).toContain(formatMoney('3250.50'));
    // The phone version of the amount, with the sign.
    expect(rows[0].querySelector('.mat-column-amount .phone-only')?.textContent).toContain('−');
    expect(rows[1].textContent).toContain(`+${formatMoney('1250.50')}`);
  });

  it('404 → "Transaction not found" with a way back', async () => {
    get.mockReturnValue(throwError(() => ({ code: 'RESOURCE_NOT_FOUND' }) as ProblemDetail));
    await harness.navigateByUrl('/admin/transactions/nope');
    expect(el().querySelector('h1')?.textContent).toBe('Transaction not found');
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('other errors → banner with Try again', async () => {
    get.mockReturnValue(throwError(() => ({ code: 'INTERNAL_ERROR' }) as ProblemDetail));
    await harness.navigateByUrl('/admin/transactions/t-1');
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('Something went wrong');

    get.mockReturnValue(of(deposit()));
    el().querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    harness.detectChanges();
    expect(el().querySelectorAll('.entries tr.mat-mdc-row')).toHaveLength(2);
  });

  it('the back link keeps the search it came from', async () => {
    const back = '/admin/transactions?channel=ATM&page=2';
    await TestBed.inject(Router).navigateByUrl('/admin/transactions/t-1', { state: { back } });
    harness.detectChanges();
    expect(el().querySelector('.back')?.getAttribute('href')).toBe(back);
  });

  it('without a search to go back to, the link is the plain search', async () => {
    await harness.navigateByUrl('/admin/transactions/t-1');
    expect(el().querySelector('.back')?.getAttribute('href')).toBe('/admin/transactions');
  });
});
