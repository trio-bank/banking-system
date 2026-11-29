import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { ProblemDetail, TransactionDto } from '../../../core/api/models';
import { Clipboard } from '@angular/cdk/clipboard';
import { AccountsApi } from '../../../core/api/services/accounts-api';
import { PaymentsApi } from '../../../core/api/services/payments-api';
import { mockAccounts, resetMockBank } from '../../../../testing/mock-bank';
import { formatMoney } from '../../../shared/pipes';
import { directionForMe, TransactionDetailsPage } from './transaction-details-page';

@Component({ template: '' })
class EmptyPage {}

const problem = (code: string, status: number): ProblemDetail => ({
  type: 'about:blank',
  title: code,
  status,
  detail: '',
  instance: '/api/v1/transactions/tx-1',
  code,
  traceId: '',
  timestamp: '2026-11-29T12:00:00Z',
  errors: [],
});

const ANNA = { name: 'Anna Nowak', iban: 'PL45999000121000000000000001', ownAccount: true };
const JAN = { name: 'Jan Kowalski', iban: 'PL18999000121000000000000002', ownAccount: false };

const SENT: TransactionDto = {
  id: 'tx-1',
  reference: 'TB202611290000000051',
  type: 'INTERNAL_TRANSFER',
  status: 'COMPLETED',
  channel: 'WEB',
  amount: '150.00',
  currency: 'PLN',
  title: 'Dinner',
  sender: ANNA,
  recipient: JAN,
  createdAt: '2026-11-29T12:02:11Z',
  bookedAt: '2026-11-29T12:02:11Z',
};

resetMockBank();
const [PERSONAL, SAVINGS] = mockAccounts().map((account) => ({ ...account }));

describe('TransactionDetailsPage', () => {
  const getTransaction = vi.fn();
  const list = vi.fn();
  const copy = vi.fn();
  let harness: RouterTestingHarness;

  const open = async (id = 'tx-1') => {
    harness ??= await RouterTestingHarness.create();
    await harness.navigateByUrl(`/app/transactions/${id}`, TransactionDetailsPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    return harness.routeNativeElement!;
  };

  beforeEach(() => {
    getTransaction.mockReset();
    getTransaction.mockReturnValue(of(SENT));
    list.mockReset();
    list.mockReturnValue(of([PERSONAL, SAVINGS]));
    copy.mockReset();
    copy.mockReturnValue(true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'app/transactions/:transactionId', component: TransactionDetailsPage },
            { path: 'app/dashboard', component: EmptyPage },
            { path: 'app/accounts/:id', component: EmptyPage },
          ],
          withComponentInputBinding(),
        ),
        { provide: PaymentsApi, useValue: { getTransaction } },
        { provide: AccountsApi, useValue: { list } },
        { provide: Clipboard, useValue: { copy } },
      ],
    });
    harness = undefined!;
  });

  it('US-13 shows reference, type, date, amount, title and both parties', async () => {
    const text = (await open()).textContent ?? '';

    expect(getTransaction).toHaveBeenCalledWith('tx-1');
    expect(text).toContain('Dinner');
    expect(text).toContain('TB202611290000000051');
    expect(text).toContain('Transfer');
    expect(text).not.toContain('Online'); // the channel says nothing for a web transfer
    expect(text).not.toContain('Completed'); // every operation is completed: no chip
    expect(text).toContain(PERSONAL.name); // my side: the account name, not my own name
    expect(text).toContain('PL45 9990 0012 1000 0000 0000 0001');
    expect(text).toContain('Jan Kowalski');
    expect(text).toContain('PL18 9990 0012 1000 0000 0000 0002');
  });

  it('money I sent has a minus, money I got a plus, an own transfer no sign', async () => {
    const amount = async (t: TransactionDto) => {
      getTransaction.mockReturnValue(of(t));
      const el = await open(t.id);
      return el.querySelector('[data-testid=amount]')?.textContent?.trim();
    };

    expect(await amount(SENT)).toBe(`−${formatMoney('150')}`);
    expect(await amount({ ...SENT, id: 'tx-2', sender: JAN, recipient: ANNA })).toBe(
      `+${formatMoney('150')}`,
    );
    expect(await amount({ ...SENT, id: 'tx-3', recipient: { ...ANNA, iban: JAN.iban } })).toBe(
      formatMoney('150'),
    );
  });

  it('cash: "Cash · ATM" instead of "Trio Bank", and no IBAN on that side', async () => {
    getTransaction.mockReturnValue(
      of({
        ...SENT,
        type: 'CASH_DEPOSIT',
        channel: 'ATM',
        sender: { name: 'Trio Bank', iban: null, ownAccount: false },
        recipient: ANNA,
      }),
    );
    const el = await open();

    expect(el.textContent).toContain('Cash');
    expect(el.textContent).toContain('ATM');
    expect(el.textContent).not.toContain('Trio Bank');
    expect(el.querySelectorAll('.muted')).toHaveLength(2); // "ATM" and my IBAN
  });

  it('interest keeps the bank name', async () => {
    getTransaction.mockReturnValue(
      of({
        ...SENT,
        type: 'INTEREST',
        channel: 'SYSTEM',
        sender: { name: 'Trio Bank', iban: null, ownAccount: false },
        recipient: { name: 'Anna Nowak', iban: SAVINGS.iban, ownAccount: true },
      }),
    );
    expect((await open()).textContent).toContain('Trio Bank');
  });

  it('my accounts are shown by their names: an own transfer reads "from A to B"', async () => {
    getTransaction.mockReturnValue(
      of({
        ...SENT,
        type: 'OWN_TRANSFER',
        sender: { name: 'Anna Nowak', iban: PERSONAL.iban, ownAccount: true },
        recipient: { name: 'Anna Nowak', iban: SAVINGS.iban, ownAccount: true },
      }),
    );
    const text = (await open()).textContent ?? '';

    expect(text).toContain(PERSONAL.name);
    expect(text).toContain(SAVINGS.name);
    expect(text).not.toContain('Anna Nowak');
  });

  it('if my accounts fail to load, the names from the transaction stay', async () => {
    list.mockReturnValue(throwError(() => problem('INTERNAL_ERROR', 500)));
    const el = await open();

    expect(el.textContent).toContain('Anna Nowak');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('one Date row when it was booked at once', async () => {
    const text = (await open()).textContent ?? '';
    expect(text).toContain('Date');
    expect(text).not.toContain('Booked');
  });

  it('booked later: both dates are shown', async () => {
    getTransaction.mockReturnValue(of({ ...SENT, bookedAt: '2026-11-30T08:00:00Z' }));
    expect((await open()).textContent).toContain('Booked');
  });

  it('copies the reference', async () => {
    const el = await open();
    el.querySelector<HTMLButtonElement>('[aria-label="Copy reference"]')!.click();
    expect(copy).toHaveBeenCalledWith('TB202611290000000051');
  });

  it('a transaction not booked yet says so', async () => {
    getTransaction.mockReturnValue(of({ ...SENT, status: 'PENDING', bookedAt: null }));
    const text = (await open()).textContent ?? '';

    expect(text).toContain('Pending');
    expect(text).toContain('Not yet');
  });

  it('TC-33 404 (not mine or not existing) → "Transaction not found"', async () => {
    getTransaction.mockReturnValue(throwError(() => problem('RESOURCE_NOT_FOUND', 404)));
    const el = await open();

    expect(el.querySelector('h1')?.textContent).toBe('Transaction not found');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('other error → banner, and "Try again" loads again', async () => {
    getTransaction.mockReturnValueOnce(throwError(() => problem('INTERNAL_ERROR', 500)));
    const el = await open();
    expect(el.querySelector('[role=alert]')).not.toBeNull();

    el.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(getTransaction).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain('TB202611290000000051');
  });

  it('Back goes to the previous page', async () => {
    harness = await RouterTestingHarness.create('/app/accounts/acc-1');
    const el = await open();
    const back = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => undefined);
    el.querySelector<HTMLButtonElement>('.back')!.click();

    expect(back).toHaveBeenCalled();
  });

  it('Back on a page opened by a link goes Home', async () => {
    const el = await open();
    el.querySelector<HTMLButtonElement>('.back')!.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/app/dashboard');
  });
});

describe('directionForMe', () => {
  it.each([
    [true, false, 'OUTGOING'],
    [false, true, 'INCOMING'],
    [true, true, null],
  ])('sender mine %s, recipient mine %s → %s', (senderOwn, recipientOwn, expected) => {
    const t = {
      ...SENT,
      sender: { ...ANNA, ownAccount: senderOwn },
      recipient: { ...JAN, ownAccount: recipientOwn },
    };
    expect(directionForMe(t)).toBe(expected);
  });
});
