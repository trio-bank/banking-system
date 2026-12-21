import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { StatusChangeRequest } from '../models';
import { AdminApi } from './admin-api';

const API = '/api/v1/admin';
const ID = '7d1e4c22-5b3a-4a8e-b0f1-93c2d4e5f601';
const KEY = '3f2b8c1e-0000-4000-8000-000000000001';

describe('AdminApi', () => {
  let api: AdminApi;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(AdminApi);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  describe('D1 customer search', () => {
    it('sends no params without filters', () => {
      api.searchCustomers().subscribe();
      const req = backend.expectOne({ method: 'GET', url: `${API}/customers` });
      expect(req.request.params.keys()).toEqual([]);
      req.flush({});
    });

    it('sends query, status and paging, and skips an empty query', () => {
      api.searchCustomers({ query: 'nowak', userStatus: 'BLOCKED', page: 1, size: 50 }).subscribe();
      const req = backend.expectOne((r) => r.url === `${API}/customers`);
      expect(req.request.urlWithParams).toBe(
        `${API}/customers?query=nowak&userStatus=BLOCKED&page=1&size=50`,
      );
      req.flush({});

      api.searchCustomers({ query: '', page: 0 }).subscribe();
      expect(backend.expectOne((r) => r.url === `${API}/customers`).request.params.keys()).toEqual([
        'page',
      ]);
    });
  });

  it('D2 gets one customer and returns the body', () => {
    let body: unknown;
    api.getCustomer(ID).subscribe((res) => (body = res));
    backend.expectOne({ method: 'GET', url: `${API}/customers/${ID}` }).flush({ accounts: [] });
    expect(body).toEqual({ accounts: [] });
  });

  describe('D3–D7 status changes', () => {
    it.each([
      ['D3 block user', 'blockUser', `/users/${ID}/block`],
      ['D6 block account', 'blockAccount', `/accounts/${ID}/block`],
    ] as const)('%s posts the reason', (_, method, path) => {
      const block = api[method].bind(api) as (
        id: string,
        request: { reason: string },
      ) => Observable<unknown>;

      block(ID, { reason: 'Suspicious activity' }).subscribe();
      const req = backend.expectOne({ method: 'POST', url: `${API}${path}` });
      expect(req.request.body).toEqual({ reason: 'Suspicious activity' });
      req.flush({});
    });

    it.each([
      ['D4 unblock user', 'unblockUser', `/users/${ID}/unblock`],
      ['D5 unlock user', 'unlockUser', `/users/${ID}/unlock`],
      ['D7 unblock account', 'unblockAccount', `/accounts/${ID}/unblock`],
    ] as const)('%s works with or without a reason', (_, method, path) => {
      // the three methods differ only in their return type
      const change = api[method].bind(api) as (
        id: string,
        request?: StatusChangeRequest,
      ) => Observable<unknown>;

      change(ID).subscribe();
      const bare = backend.expectOne({ method: 'POST', url: `${API}${path}` });
      expect(bare.request.body).toEqual({});
      bare.flush({});

      change(ID, { reason: 'Checked by phone' }).subscribe();
      const withReason = backend.expectOne({ method: 'POST', url: `${API}${path}` });
      expect(withReason.request.body).toEqual({ reason: 'Checked by phone' });
      withReason.flush({});
    });
  });

  it.each([
    ['D8 deposit', 'branchDeposit', '/branch/deposits'],
    ['D9 withdrawal', 'branchWithdrawal', '/branch/withdrawals'],
  ] as const)('%s posts the request with the Idempotency-Key header', (_, method, path) => {
    const request = { iban: 'PL45999000121000000000000001', amount: '1000.00', title: null };
    api[method](request, KEY).subscribe();
    const req = backend.expectOne({ method: 'POST', url: `${API}${path}` });
    expect(req.request.body).toEqual(request);
    expect(req.request.headers.get('Idempotency-Key')).toBe(KEY);
    req.flush({});
  });

  describe('D10 transaction search', () => {
    it('sends the filters, with type repeated for each value', () => {
      api
        .searchTransactions({
          from: '2026-10-01',
          to: '2026-10-31',
          type: ['CASH_DEPOSIT', 'CASH_WITHDRAWAL'],
          status: 'COMPLETED',
          channel: 'BRANCH',
          iban: 'PL45999000121000000000000001',
          reference: 'TB2026',
          page: 0,
          size: 20,
        })
        .subscribe();
      const req = backend.expectOne((r) => r.url === `${API}/transactions`);
      expect(req.request.method).toBe('GET');
      expect(req.request.urlWithParams).toBe(
        `${API}/transactions?from=2026-10-01&to=2026-10-31` +
          '&type=CASH_DEPOSIT&type=CASH_WITHDRAWAL&status=COMPLETED&channel=BRANCH' +
          '&iban=PL45999000121000000000000001&reference=TB2026&page=0&size=20',
      );
      req.flush({});
    });

    it('skips an empty type list and unset filters', () => {
      api.searchTransactions({ type: [], status: undefined, page: 2 }).subscribe();
      const req = backend.expectOne((r) => r.url === `${API}/transactions`);
      expect(req.request.params.keys()).toEqual(['page']);
      req.flush({});
    });
  });

  it('D11 gets one transaction without an Idempotency-Key', () => {
    api.getTransaction(ID).subscribe();
    const req = backend.expectOne({ method: 'GET', url: `${API}/transactions/${ID}` });
    expect(req.request.headers.has('Idempotency-Key')).toBe(false);
    req.flush({});
  });

  it('D12 sends the audit filters, with action repeated', () => {
    api
      .auditEvents({
        from: '2026-10-01',
        action: ['USER_BLOCKED', 'USER_UNBLOCKED'],
        actorEmail: 'admin@triobank.local',
        targetId: ID,
        page: 0,
      })
      .subscribe();
    const req = backend.expectOne((r) => r.url === `${API}/audit-events`);
    expect(req.request.method).toBe('GET');
    expect(req.request.urlWithParams).toBe(
      `${API}/audit-events?from=2026-10-01&action=USER_BLOCKED&action=USER_UNBLOCKED` +
        `&actorEmail=admin@triobank.local&targetId=${ID}&page=0`,
    );
    req.flush({});
  });

  it.each([
    [
      'D13 accrual',
      () => api.runInterestAccrual('2026-10-23'),
      '/jobs/interest-accrual?date=2026-10-23',
    ],
    [
      'D14 capitalization',
      () => api.runInterestCapitalization('2026-10'),
      '/jobs/interest-capitalization?month=2026-10',
    ],
  ])('%s posts with the date in the query and no body', (_, call, path) => {
    call().subscribe();
    const req = backend.expectOne((r) => r.urlWithParams === `${API}${path}`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    req.flush({});
  });

  it('D15 gets the ledger integrity', () => {
    api.ledgerIntegrity().subscribe();
    backend.expectOne({ method: 'GET', url: `${API}/ledger/integrity` }).flush({});
  });
});
