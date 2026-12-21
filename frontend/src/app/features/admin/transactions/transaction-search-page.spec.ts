import { TestBed } from '@angular/core/testing';
import { convertToParamMap, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import {
  AdminTransactionDto,
  AdminTransactionQuery,
  PageResponse,
  ProblemDetail,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import {
  isFiltered,
  NO_SEARCH,
  readSearch,
  searchParams,
  searchQuery,
  TransactionSearchPage,
} from './transaction-search-page';

const IBAN = 'PL45999000121000000000000001';

const read = (params: Record<string, string | string[]>) => readSearch(convertToParamMap(params));

describe('transaction search: URL and query', () => {
  it('reads every filter from the URL', () => {
    expect(
      read({
        from: '2026-12-01',
        to: '2026-12-13',
        type: ['TAX', 'CASH_DEPOSIT'],
        status: 'COMPLETED',
        channel: 'BRANCH',
        iban: 'pl45 9990 0012 1000 0000 0000 0001',
        ref: ' tb202612130000000001 ',
        page: '3',
      }),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-13',
      types: ['CASH_DEPOSIT', 'TAX'], // in the list's order
      status: 'COMPLETED',
      channel: 'BRANCH',
      iban: IBAN,
      reference: 'TB202612130000000001',
      page: 2,
    });
  });

  it('leaves out what is wrong in the URL', () => {
    expect(
      read({
        from: '2026-02-31',
        to: 'yesterday',
        type: ['NOPE'],
        status: 'DONE',
        channel: 'FAX',
        iban: 'PL45999000121000000000000002', // bad checksum
        page: '-1',
      }),
    ).toEqual(NO_SEARCH);
  });

  it('swaps a period typed the wrong way round', () => {
    const s = read({ from: '2026-12-13', to: '2026-12-01' });
    expect([s.from, s.to]).toEqual(['2026-12-01', '2026-12-13']);
  });

  it('sends only the filters that are set, with a 0-based page', () => {
    expect(searchQuery(NO_SEARCH)).toEqual<AdminTransactionQuery>({ page: 0, size: 20 });
    expect(
      searchQuery({ ...NO_SEARCH, types: ['TAX'], iban: IBAN, from: '2026-12-01', page: 1 }),
    ).toEqual<AdminTransactionQuery>({
      from: '2026-12-01',
      type: ['TAX'],
      iban: IBAN,
      page: 1,
      size: 20,
    });
  });

  it('URL params: empty ones are null, the page counts from 1', () => {
    expect(searchParams({ ...NO_SEARCH, reference: 'TB1', page: 1 })).toEqual({
      from: null,
      to: null,
      type: null,
      status: null,
      channel: null,
      iban: null,
      ref: 'TB1',
      page: 2,
    });
  });

  it('a page alone is not a filter', () => {
    expect(isFiltered({ ...NO_SEARCH, page: 4 })).toBe(false);
    expect(isFiltered({ ...NO_SEARCH, channel: 'ATM' })).toBe(true);
  });
});

const transaction = (n: number): AdminTransactionDto => ({
  id: `t-${n}`,
  reference: `TB2026121300000000${String(n).padStart(2, '0')}`,
  type: 'CASH_DEPOSIT',
  status: 'COMPLETED',
  channel: 'BRANCH',
  amount: '100.00',
  currency: 'PLN',
  title: 'Branch cash deposit',
  sender: {
    name: 'Bank cash',
    iban: null,
    ownAccount: false,
    accountId: 'c',
    systemCode: 'BANK_CASH',
  },
  recipient: {
    name: 'Anna Nowak',
    iban: IBAN,
    ownAccount: false,
    accountId: 'a',
    systemCode: null,
  },
  initiatedBy: null,
  entries: [],
  createdAt: '2026-12-13T10:00:00Z',
  bookedAt: '2026-12-13T10:00:00Z',
});

const pageOf = (count: number, total = count): PageResponse<AdminTransactionDto> => ({
  content: Array.from({ length: count }, (_, i) => transaction(i + 1)),
  page: 0,
  size: 20,
  totalElements: total,
  totalPages: Math.ceil(total / 20),
});

describe('TransactionSearchPage', () => {
  let harness: RouterTestingHarness;
  const search =
    vi.fn<(q: AdminTransactionQuery) => Observable<PageResponse<AdminTransactionDto>>>();

  beforeEach(async () => {
    vi.useFakeTimers();
    search.mockReset().mockReturnValue(of(pageOf(3)));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/transactions', component: TransactionSearchPage }]),
        { provide: AdminApi, useValue: { searchTransactions: search } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => vi.useRealTimers());

  const el = () => harness.routeNativeElement!;
  const url = () => TestBed.inject(Router).url;
  const lastQuery = () => search.mock.lastCall![0];

  async function open(path = '/admin/transactions') {
    await harness.navigateByUrl(path);
    await vi.runAllTimersAsync();
    harness.detectChanges();
  }

  async function type(label: string, value: string) {
    const input = el().querySelector<HTMLInputElement>(`input[placeholder^="${label}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(300); // the typing pause
    await vi.runAllTimersAsync(); // the navigation
    harness.detectChanges();
  }

  it('loads the first page without filters and shows the rows', async () => {
    await open();
    expect(lastQuery()).toEqual({ page: 0, size: 20 });
    expect(el().querySelectorAll('tr.mat-mdc-row')).toHaveLength(3);
    expect(el().textContent).toContain('3 transactions');
    const link = el().querySelector<HTMLAnchorElement>('.row-link')!;
    expect(link.getAttribute('href')).toBe('/admin/transactions/t-1');
  });

  it('sends the filters from the URL', async () => {
    await open('/admin/transactions?channel=ATM&type=TAX&page=2');
    expect(lastQuery()).toEqual({ type: ['TAX'], channel: 'ATM', page: 1, size: 20 });
  });

  it('a typed reference goes to the URL and back to page 1', async () => {
    await open('/admin/transactions?page=3');
    await type('TB', 'tb2026');
    expect(url()).toBe('/admin/transactions?ref=TB2026');
    expect(lastQuery()).toEqual({ reference: 'TB2026', page: 0, size: 20 });
  });

  it('an IBAN is sent only when it is valid', async () => {
    await open();
    await type('PL00', 'PL45 9990');
    expect(url()).toBe('/admin/transactions');
    expect(el().textContent).toContain('Not a valid account number yet.');

    await type('PL00', '45999000121000000000000001');
    expect(url()).toBe(`/admin/transactions?iban=${IBAN}`);
  });

  it('no results with filters → Clear filters resets the URL', async () => {
    search.mockReturnValue(of(pageOf(0)));
    await open('/admin/transactions?status=REJECTED');
    expect(el().textContent).toContain('No transactions match these filters.');
    // One Clear button only, above: the empty message just points to it.
    const clearButtons = [...el().querySelectorAll('button')].filter((b) =>
      b.textContent?.includes('Clear filters'),
    );
    expect(clearButtons).toHaveLength(1);

    const clear = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Clear filters'),
    )!;
    clear.click();
    await vi.runAllTimersAsync();
    expect(url()).toBe('/admin/transactions');
  });

  it('shows an error with Try again', async () => {
    search.mockReturnValue(throwError(() => ({ code: 'INTERNAL_ERROR' }) as ProblemDetail));
    await open();
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('Something went wrong');

    search.mockReturnValue(of(pageOf(1)));
    el().querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    harness.detectChanges();
    expect(el().querySelectorAll('tr.mat-mdc-row')).toHaveLength(1);
  });

  it('a new search cancels the one still loading', async () => {
    const slow = new Subject<PageResponse<AdminTransactionDto>>();
    search.mockReturnValueOnce(slow);
    await open();
    expect(slow.observed).toBe(true);
    await open('/admin/transactions?channel=WEB');
    expect(slow.observed).toBe(false);
  });
});
