import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable } from 'rxjs';
import {
  AdminAccountDto,
  AdminTransactionDto,
  AuditEventDto,
  JobRunResponse,
  LedgerIntegrityDto,
  PageResponse,
  ProblemDetail,
} from '../models';
import { MOCK_DELAY_MS, mockApiInterceptor } from './mock-api.interceptor';
import { resetMocks } from './mock-routes';
import { mockIban } from './transactions.mocks';

const API = '/api/v1';
const AUTH = { headers: { Authorization: 'Bearer any-token' } };
const ID = '845c48e3-f4d4-4a6c-8606-a4e3652befb5';

describe('mockApiInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  // The first import() of a file takes longer than one timer tick. Load it once up front.
  beforeAll(() => import('./mock-routes'));

  beforeEach(() => {
    vi.useFakeTimers();
    resetMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([mockApiInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
  });

  /** Skips the fake delay, returns the body or the error. */
  async function send<T>(request: Observable<T>) {
    const result = firstValueFrom(request).then(
      (body) => ({ body, error: undefined }),
      (error: HttpErrorResponse) => ({ body: undefined, error }),
    );
    await vi.advanceTimersByTimeAsync(MOCK_DELAY_MS);
    return result;
  }

  const block = (reason: unknown, id = ID) =>
    send(http.post<AdminAccountDto>(`${API}/admin/accounts/${id}/block`, { reason }, AUTH));
  const unblock = (body: object = {}, id = ID) =>
    send(http.post<AdminAccountDto>(`${API}/admin/accounts/${id}/unblock`, body, AUTH));
  const code = (error?: HttpErrorResponse) => (error?.error as ProblemDetail | undefined)?.code;

  it.each([
    ['POST', '/auth/login'],
    ['GET', '/admin/customers'],
    ['POST', '/admin/users/42/block'],
    ['GET', '/admin/accounts/42/block'],
  ])('sends %s %s to the real backend', async (method, path) => {
    http.request(method, `${API}${path}`).subscribe();
    await vi.advanceTimersByTimeAsync(0); // the mock list is loaded first
    backend.expectOne({ method, url: `${API}${path}` }).flush(null);
  });

  it('passes other URLs on right away, without loading the mocks', () => {
    http.get('/assets/config.json').subscribe();
    backend.expectOne('/assets/config.json').flush(null);
  });

  it('gives 401 without a token, like the backend', async () => {
    const { error } = await send(http.post(`${API}/admin/accounts/${ID}/block`, {}));
    expect(error?.status).toBe(401);
    expect(code(error)).toBe('UNAUTHENTICATED');
  });

  describe('D6/D7 account block and unblock', () => {
    it('blocks with the trimmed reason, then unblocks', async () => {
      const blocked = await block('  Court order  ');
      expect(blocked.body).toEqual({ id: ID, status: 'BLOCKED', statusReason: 'Court order' });

      const active = await unblock();
      expect(active.body).toEqual({ id: ID, status: 'ACTIVE', statusReason: null });
    });

    it('block needs a reason of 5–255 characters', async () => {
      expect(code((await block('')).error)).toBe('VALIDATION_ERROR');
      const short = await block('abc');
      expect((short.error?.error as ProblemDetail).errors[0]).toMatchObject({
        field: 'reason',
        code: 'TOO_SHORT',
      });
      expect(code((await block('x'.repeat(256))).error)).toBe('VALIDATION_ERROR');
    });

    it('a second block or unblock in a row is an invalid transition', async () => {
      await block('Court order');
      const again = await block('Court order');
      expect(again.error?.status).toBe(409);
      expect(code(again.error)).toBe('INVALID_STATE_TRANSITION');

      await unblock();
      expect(code((await unblock()).error)).toBe('INVALID_STATE_TRANSITION');
    });
  });
  describe('D8/D9 branch cash', () => {
    const IBAN = 'PL45999000121000000000000001';
    const cash = (kind: 'deposits' | 'withdrawals', body: object, key = 'key-1') =>
      send(
        http.post<AdminTransactionDto>(`${API}/admin/branch/${kind}`, body, {
          headers: { ...AUTH.headers, 'Idempotency-Key': key },
        }),
      );

    it('books a deposit with channel BRANCH and the new balance in the entries', async () => {
      const { body } = await cash('deposits', { iban: IBAN, amount: '0.01', title: null });
      expect(body).toMatchObject({
        type: 'CASH_DEPOSIT',
        channel: 'BRANCH',
        amount: '0.01',
        title: 'Branch cash deposit',
        recipient: { iban: IBAN },
      });
      expect(body?.entries.find((e) => e.iban === IBAN)?.balanceAfter).toBe('5000.01');
    });

    it('the same key gives the first answer again, other data with it gives 409', async () => {
      const first = await cash('withdrawals', { iban: IBAN, amount: '100.00' });
      const again = await cash('withdrawals', { iban: IBAN, amount: '100.00' });
      expect(again.body).toEqual(first.body);
      expect(again.body?.entries[0].balanceAfter).toBe('4900.00'); // booked once

      const other = await cash('withdrawals', { iban: IBAN, amount: '200.00' });
      expect(code(other.error)).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it.each([
      [{ iban: IBAN, amount: '100000.01' }, 'CASH_AMOUNT_INVALID'],
      [{ iban: IBAN, amount: '5000.01' }, 'INSUFFICIENT_FUNDS'],
      [{ iban: 'PL45999000121000000000000002', amount: '1.00' }, 'VALIDATION_ERROR'],
      [
        { iban: 'PL25999000129000000000000001', amount: '1.00' },
        'OPERATION_NOT_ALLOWED_FOR_ACCOUNT',
      ],
      [{ iban: 'PL61109010140000071219812874', amount: '1.00' }, 'RESOURCE_NOT_FOUND'],
    ])('withdrawal %o → %s', async (body, expected) => {
      expect(code((await cash('withdrawals', body)).error)).toBe(expected);
    });
  });
  describe('D10 transaction search', () => {
    const find = (params: Record<string, string | string[]> = {}) =>
      send(
        http.get<PageResponse<AdminTransactionDto>>(`${API}/admin/transactions`, {
          ...AUTH,
          params,
        }),
      );

    it('makes valid IBANs', () => {
      expect(mockIban('1000000000000001')).toBe('PL45999000121000000000000001');
      expect(mockIban('9000000000000001')).toBe('PL25999000129000000000000001');
    });

    it('gives pages, newest first, without entries', async () => {
      const { body } = await find({ size: '15', page: '1' });
      expect(body).toMatchObject({ page: 1, size: 15, totalElements: 40, totalPages: 3 });
      expect(body!.content).toHaveLength(15);
      const times = body!.content.map((t) => t.createdAt);
      expect([...times].sort().reverse()).toEqual(times);
      expect(body!.content.every((t) => t.entries.length === 0)).toBe(true);
    });

    it('filters by type, channel and IBAN', async () => {
      const { body } = await find({ type: ['CASH_DEPOSIT', 'TAX'], channel: 'ATM' });
      expect(body!.content.every((t) => t.type === 'CASH_DEPOSIT' && t.channel === 'ATM')).toBe(
        true,
      );

      const iban = 'PL18999000121000000000000002';
      const byIban = await find({ iban, size: '100' });
      expect(byIban.body!.totalElements).toBeGreaterThan(0);
      expect(
        byIban.body!.content.every((t) => t.sender.iban === iban || t.recipient.iban === iban),
      ).toBe(true);
    });

    it('D11 gives one transaction with both entries, or 404', async () => {
      const first = (await find()).body!.content[0];
      const { body } = await send(
        http.get<AdminTransactionDto>(`${API}/admin/transactions/${first.id}`, AUTH),
      );
      expect(body!.entries.map((e) => [e.direction, e.iban])).toEqual([
        ['DEBIT', first.sender.iban],
        ['CREDIT', first.recipient.iban],
      ]);

      const missing = await send(http.get(`${API}/admin/transactions/nope`, AUTH));
      expect(code(missing.error)).toBe('RESOURCE_NOT_FOUND');
    });

    it('a branch deposit shows up first, found by its reference', async () => {
      const deposit = await send(
        http.post<AdminTransactionDto>(
          `${API}/admin/branch/deposits`,
          { iban: 'PL45999000121000000000000001', amount: '10.00' },
          { headers: { ...AUTH.headers, 'Idempotency-Key': 'k' } },
        ),
      );
      const reference = deposit.body!.reference;
      expect((await find()).body!.content[0].reference).toBe(reference);
      const { body } = await find({ reference: reference.toLowerCase() });
      expect(body!.content.map((t) => t.id)).toEqual([deposit.body!.id]);
    });
  });
  describe('D12 audit log', () => {
    const find = (params: Record<string, string | string[]> = {}) =>
      send(http.get<PageResponse<AuditEventDto>>(`${API}/admin/audit-events`, { ...AUTH, params }));

    it('gives pages, newest first', async () => {
      const { body } = await find();
      expect(body!.totalElements).toBe(51);
      const times = body!.content.map((e) => e.occurredAt);
      expect([...times].sort().reverse()).toEqual(times);
    });

    it('filters by action and by a part of the email', async () => {
      const failed = await find({ action: ['LOGIN_FAILED', 'USER_LOCKED'], size: '100' });
      expect(
        failed.body!.content.every((e) => ['LOGIN_FAILED', 'USER_LOCKED'].includes(e.action)),
      ).toBe(true);

      const anna = await find({ actorEmail: 'ANNA', size: '100' });
      expect(anna.body!.totalElements).toBeGreaterThan(0);
      expect(anna.body!.content.every((e) => e.actorEmail?.includes('anna'))).toBe(true);
    });

    it('an account block by the admin shows up first', async () => {
      await block('Court order');
      const { body } = await find({ targetId: ID });
      expect(body!.content[0]).toMatchObject({
        action: 'ACCOUNT_BLOCKED',
        actorEmail: 'admin@triobank.local',
        targetType: 'ACCOUNT',
        details: { reason: 'Court order' },
      });
    });
  });
  describe('D15 ledger integrity', () => {
    const integrity = () =>
      send(http.get<LedgerIntegrityDto>(`${API}/admin/ledger/integrity`, AUTH));
    const cash = async () =>
      (await integrity()).body!.systemAccounts.find((a) => a.systemCode === 'BANK_CASH')!.balance;

    it('is OK and lists the four system accounts', async () => {
      const { body } = await integrity();
      expect(body).toMatchObject({ ok: true, totalBalance: '0.00' });
      expect(body!.systemAccounts.map((a) => a.systemCode)).toEqual([
        'BANK_CASH',
        'BANK_INTEREST_EXPENSE',
        'BANK_TAX_LIABILITY',
        'BANK_FEE_INCOME',
      ]);
    });

    it('a branch deposit takes Bank cash down by the same amount', async () => {
      expect(await cash()).toBe('-48250.00');
      await send(
        http.post(
          `${API}/admin/branch/deposits`,
          { iban: 'PL45999000121000000000000001', amount: '100.00' },
          { headers: { ...AUTH.headers, 'Idempotency-Key': 'k' } },
        ),
      );
      expect(await cash()).toBe('-48350.00');
    });
  });
  describe('D13/D14 interest jobs', () => {
    const accrue = (date: string) =>
      send(
        http.post<JobRunResponse>(`${API}/admin/jobs/interest-accrual`, null, {
          ...AUTH,
          params: { date },
        }),
      );
    const capitalize = (month: string) =>
      send(
        http.post<JobRunResponse>(`${API}/admin/jobs/interest-capitalization`, null, {
          ...AUTH,
          params: { month },
        }),
      );
    const system = async (code: string) =>
      (
        await send(http.get<LedgerIntegrityDto>(`${API}/admin/ledger/integrity`, AUTH))
      ).body!.systemAccounts.find((a) => a.systemCode === code)!.balance;

    it('accrues the active savings accounts once per day; the blocked one is skipped', async () => {
      expect((await accrue('2026-12-12')).body).toMatchObject({
        job: 'INTEREST_ACCRUAL',
        parameter: '2026-12-12',
        processedAccounts: 2,
        skippedAccounts: 1,
        transactionsCreated: 0,
      });
      // Again, or an earlier day: nothing to do (BR-21).
      expect((await accrue('2026-12-12')).body).toMatchObject({ processedAccounts: 0 });
      expect((await accrue('2026-12-11')).body).toMatchObject({ processedAccounts: 0 });
    });

    it('capitalizes once per month: interest and 19% tax move the system accounts', async () => {
      await accrue('2026-12-12');
      // A day at 4%: 10 000 → 1.095890 → 1.10 (tax 0.21); 25 000 → 2.739726 → 2.74 (tax 0.52).
      expect((await capitalize('2026-11')).body).toMatchObject({
        processedAccounts: 2,
        transactionsCreated: 4,
      });
      expect(await system('BANK_INTEREST_EXPENSE')).toBe('-316.31');
      expect(await system('BANK_TAX_LIABILITY')).toBe('60.10');

      expect((await capitalize('2026-11')).body).toMatchObject({
        processedAccounts: 0,
        transactionsCreated: 0,
      });
      expect(await system('BANK_INTEREST_EXPENSE')).toBe('-316.31');
    });

    it('turns down a wrong date or month', async () => {
      expect(code((await accrue('12.12.2026')).error)).toBe('VALIDATION_ERROR');
      expect(code((await capitalize('2026-13')).error)).toBe('VALIDATION_ERROR');
    });
  });
});
