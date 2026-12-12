import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable } from 'rxjs';
import { AdminAccountDto, ProblemDetail } from '../models';
import { MOCK_DELAY_MS, mockApiInterceptor } from './mock-api.interceptor';
import { resetMocks } from './mock-routes';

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
});
