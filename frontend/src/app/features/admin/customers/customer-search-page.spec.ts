import { TestBed } from '@angular/core/testing';
import { convertToParamMap, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import {
  AdminCustomerQuery,
  AdminCustomerSummaryDto,
  PageResponse,
  ProblemDetail,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { CustomerSearchPage, readSearch } from './customer-search-page';

const customer = (n: number, extra: Partial<AdminCustomerSummaryDto> = {}) => ({
  customerId: `c-${n}`,
  userId: `u-${n}`,
  customerNumber: `${10000000 + n}`,
  firstName: 'Anna',
  lastName: `Nowak${n}`,
  email: `anna${n}@example.com`,
  userStatus: 'ACTIVE' as const,
  accountsCount: 1,
  createdAt: '2026-10-24T13:02:11Z',
  ...extra,
});

const pageOf = (content: AdminCustomerSummaryDto[], total = content.length, page = 0) =>
  ({
    content,
    page,
    size: 20,
    totalElements: total,
    totalPages: Math.ceil(total / 20),
  }) satisfies PageResponse<AdminCustomerSummaryDto>;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const problem = (code: string) => ({ code, errors: [] }) as unknown as ProblemDetail;

describe('CustomerSearchPage', () => {
  const searchCustomers = vi.fn();
  let harness: RouterTestingHarness;

  const open = async (url = '/admin/customers') => {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    harness.detectChanges();
    return harness.routeNativeElement as HTMLElement;
  };

  const lastQuery = (): AdminCustomerQuery => searchCustomers.mock.lastCall?.[0];
  const url = () => TestBed.inject(Router).url;
  const rows = (el: HTMLElement) =>
    [...el.querySelectorAll('tr[mat-row]')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
    );
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
  };

  beforeEach(() => {
    searchCustomers.mockReset().mockReturnValue(of(pageOf([customer(1), customer(2)])));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'admin/customers', component: CustomerSearchPage },
          { path: 'admin/customers/:id', children: [] },
        ]),
        { provide: AdminApi, useValue: { searchCustomers } },
      ],
    });
  });

  it('lists all customers on open, 20 per page, a row links to the details', async () => {
    const el = await open();

    expect(lastQuery()).toEqual({ query: '', userStatus: undefined, page: 0, size: 20 });
    expect(rows(el)).toEqual([
      ['10000001', 'Anna Nowak1', 'anna1@example.com', 'Active'],
      ['10000002', 'Anna Nowak2', 'anna2@example.com', 'Active'],
    ]);
    expect(el.querySelector('tr[mat-row] a')?.getAttribute('href')).toBe('/admin/customers/c-1');
    expect(el.querySelector('.count')?.textContent?.trim()).toBe('2 customers');
  });

  it('TC-60 typing searches after a short pause and puts the search in the URL', async () => {
    const el = await open();
    const input = el.querySelector<HTMLInputElement>('input')!;

    input.value = '  nowak ';
    input.dispatchEvent(new Event('input'));
    await pause(350); // past the typing delay
    await settle();

    expect(url()).toBe('/admin/customers?q=nowak');
    expect(lastQuery().query).toBe('nowak');
  });

  it('does not send one letter and says why', async () => {
    const el = await open();
    const input = el.querySelector<HTMLInputElement>('input')!;

    input.value = 'a';
    input.dispatchEvent(new Event('input'));
    await pause(350); // past the typing delay
    harness.detectChanges();

    expect(searchCustomers).toHaveBeenCalledTimes(1); // only the first load
    expect(el.textContent).toContain('Type at least 2 characters.');
  });

  it('reads the search from the URL: query, status and page', async () => {
    const el = await open('/admin/customers?q=nowak&status=BLOCKED&page=3');

    expect(lastQuery()).toEqual({ query: 'nowak', userStatus: 'BLOCKED', page: 2, size: 20 });
    expect(el.querySelector<HTMLInputElement>('input')!.value).toBe('nowak');
  });

  it('a page change goes to the URL and loads that page', async () => {
    searchCustomers.mockReturnValue(of(pageOf([customer(1)], 45)));
    const el = await open('/admin/customers?q=nowak');

    el.querySelector<HTMLButtonElement>('.mat-mdc-paginator-navigation-next')!.click();
    await settle();

    expect(url()).toBe('/admin/customers?q=nowak&page=2');
    expect(lastQuery().page).toBe(1);
  });

  it('marks blocked and locked users', async () => {
    searchCustomers.mockReturnValue(
      of(pageOf([customer(1, { userStatus: 'BLOCKED' }), customer(2, { userStatus: 'LOCKED' })])),
    );
    const el = await open();

    expect(rows(el).map((r) => r[3])).toEqual(['Blocked', 'Locked']);
  });

  it('nothing found: says so and Clear search starts over', async () => {
    searchCustomers.mockReturnValue(of(pageOf([])));
    const el = await open('/admin/customers?q=zzz&status=CLOSED');

    expect(el.textContent).toContain('No customers match this search.');
    searchCustomers.mockReturnValue(of(pageOf([customer(1)])));
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Clear'))!.click();
    await settle();

    expect(url()).toBe('/admin/customers');
    expect(lastQuery()).toEqual({ query: '', userStatus: undefined, page: 0, size: 20 });
    expect(rows(el)).toHaveLength(1);
  });

  it('no customers at all: no Clear button', async () => {
    searchCustomers.mockReturnValue(of(pageOf([])));
    const el = await open();

    expect(el.textContent).toContain('No customers yet.');
    expect(el.querySelector('.empty button')).toBeNull();
  });

  it('shows the error and Try again asks again', async () => {
    searchCustomers.mockReturnValue(throwError(() => problem('NETWORK_ERROR')));
    const el = await open();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('Cannot reach the server');
    searchCustomers.mockReturnValue(of(pageOf([customer(1)])));
    el.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    harness.detectChanges();

    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(rows(el)).toHaveLength(1);
  });
});

describe('readSearch', () => {
  const read = (params: Record<string, string>) => readSearch(convertToParamMap(params));

  it('defaults to everything, first page', () => {
    expect(read({})).toEqual({ q: '', status: null, page: 0 });
  });

  it('ignores a too short query, an unknown status and a bad page', () => {
    expect(read({ q: ' a ', status: 'HACKED', page: 'abc' })).toEqual({
      q: '',
      status: null,
      page: 0,
    });
    expect(read({ page: '-4' }).page).toBe(0);
    expect(read({ page: '1' }).page).toBe(0);
  });

  it('cuts the query to 100 characters', () => {
    expect(read({ q: 'x'.repeat(150) }).q).toHaveLength(100);
  });
});
