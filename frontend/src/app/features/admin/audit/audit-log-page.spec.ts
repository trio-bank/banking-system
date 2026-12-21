import { TestBed } from '@angular/core/testing';
import { convertToParamMap, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import {
  AuditEventDto,
  AuditEventQuery,
  PageResponse,
  ProblemDetail,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import {
  actionLabel,
  actorText,
  auditParams,
  auditQuery,
  AuditLogPage,
  detailRows,
  isWarning,
  keyLabel,
  NO_AUDIT_SEARCH,
  readAuditSearch,
} from './audit-log-page';

const TARGET = '149ca121-0d61-4034-a855-6853ecd48a34';
const read = (params: Record<string, string | string[]>) =>
  readAuditSearch(convertToParamMap(params));

const event = (n: number, extra: Partial<AuditEventDto> = {}): AuditEventDto => ({
  id: `e-${n}`,
  occurredAt: '2026-12-13T10:00:00Z',
  actorUserId: 'u-admin',
  actorEmail: 'admin@triobank.local',
  actorRole: 'ADMIN',
  action: 'ACCOUNT_BLOCKED',
  targetType: 'ACCOUNT',
  targetId: TARGET,
  ipAddress: '192.168.1.20',
  details: { reason: 'Court order' },
  ...extra,
});

const pageOf = (events: AuditEventDto[]): PageResponse<AuditEventDto> => ({
  content: events,
  page: 0,
  size: 20,
  totalElements: events.length,
  totalPages: 1,
});

describe('audit log: labels', () => {
  it('turns an action into words, also a new one', () => {
    expect(actionLabel('LOGIN_FAILED')).toBe('Login failed');
    expect(actionLabel('INTEREST_CAPITALIZATION_RUN')).toBe('Interest capitalization run');
    expect(actionLabel('SOMETHING_NEW')).toBe('Something new');
  });

  it('marks failures and blocks as warnings', () => {
    expect(isWarning('LOGIN_FAILED')).toBe(true);
    expect(isWarning('ACCOUNT_BLOCKED')).toBe(true);
    expect(isWarning('ACCOUNT_UNBLOCKED')).toBe(false);
  });

  it('makes the details readable', () => {
    expect(keyLabel('failedAttempts')).toBe('Failed attempts');
    expect(keyLabel('reason')).toBe('Reason');
    expect(detailRows({ failedAttempts: 3, reason: null, extra: { a: 1 } })).toEqual([
      { key: 'Failed attempts', value: '3' },
      { key: 'Reason', value: '—' },
      { key: 'Extra', value: '{"a":1}' },
    ]);
    expect(detailRows(null)).toEqual([]);
  });

  it('names the actor: email, System or Unknown', () => {
    expect(actorText(event(1))).toBe('admin@triobank.local');
    expect(actorText(event(1, { actorEmail: null, actorRole: 'SYSTEM' }))).toBe('System');
    expect(actorText(event(1, { actorEmail: null, actorRole: null }))).toBe('Unknown');
  });
});

describe('audit log: URL and query', () => {
  it('reads every filter from the URL', () => {
    expect(
      read({
        from: '2026-12-13',
        to: '2026-12-01',
        action: ['USER_BLOCKED', 'LOGIN_FAILED'],
        email: ' anna ',
        target: TARGET.toUpperCase(),
        page: '2',
      }),
    ).toEqual({
      from: '2026-12-01', // swapped
      to: '2026-12-13',
      actions: ['LOGIN_FAILED', 'USER_BLOCKED'], // in the list's order
      email: 'anna',
      target: TARGET,
      page: 1,
    });
  });

  it('leaves out what is wrong', () => {
    expect(read({ from: 'x', action: ['NOPE'], target: '149ca121', page: '0' })).toEqual(
      NO_AUDIT_SEARCH,
    );
  });

  it('sends only what is set, with the API names', () => {
    expect(auditQuery(NO_AUDIT_SEARCH)).toEqual<AuditEventQuery>({ page: 0, size: 20 });
    expect(
      auditQuery({ ...NO_AUDIT_SEARCH, actions: ['LOGOUT'], email: 'anna', target: TARGET }),
    ).toEqual<AuditEventQuery>({
      action: ['LOGOUT'],
      actorEmail: 'anna',
      targetId: TARGET,
      page: 0,
      size: 20,
    });
    expect(auditParams({ ...NO_AUDIT_SEARCH, email: 'anna', page: 2 })).toMatchObject({
      email: 'anna',
      page: 3,
      action: null,
    });
  });
});

describe('AuditLogPage', () => {
  let harness: RouterTestingHarness;
  const audit = vi.fn<(q: AuditEventQuery) => Observable<PageResponse<AuditEventDto>>>();

  beforeEach(async () => {
    vi.useFakeTimers();
    audit.mockReset().mockReturnValue(of(pageOf([event(1), event(2, { details: null })])));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/audit', component: AuditLogPage }]),
        { provide: AdminApi, useValue: { auditEvents: audit } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => vi.useRealTimers());

  const el = () => harness.routeNativeElement!;
  const url = () => TestBed.inject(Router).url;
  const lastQuery = () => audit.mock.lastCall![0];

  async function open(path = '/admin/audit') {
    await harness.navigateByUrl(path);
    await vi.runAllTimersAsync();
    harness.detectChanges();
  }

  async function type(placeholder: string, value: string) {
    const input = el().querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(300); // the typing pause
    await vi.runAllTimersAsync(); // the navigation
    harness.detectChanges();
  }

  it('loads the newest events without filters', async () => {
    await open();
    expect(lastQuery()).toEqual({ page: 0, size: 20 });
    expect(el().querySelectorAll('tr.event-row')).toHaveLength(2);
    expect(el().textContent).toContain('Account blocked');
    expect(el().textContent).toContain('2 events');
  });

  it('a row opens to show the details as JSON, one at a time', async () => {
    await open();
    const [first, second] = el().querySelectorAll<HTMLButtonElement>('.expand button');
    expect(first.getAttribute('aria-expanded')).toBe('false');

    first.click();
    harness.detectChanges();
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(el().querySelector('.pairs')?.textContent).toContain('Court order');
    expect(el().querySelector('.json')?.textContent).toContain('"reason": "Court order"');

    second.click();
    harness.detectChanges();
    expect(el().querySelectorAll('.detail-body')).toHaveLength(1);
    expect(el().textContent).toContain('No details for this event.');
  });

  it('a click anywhere on the row opens it, a second one closes it', async () => {
    await open();
    const row = el().querySelector<HTMLElement>('tr.event-row .mat-column-actor')!;
    row.click();
    harness.detectChanges();
    expect(el().querySelectorAll('.detail-body')).toHaveLength(1);
    row.click();
    harness.detectChanges();
    expect(el().querySelectorAll('.detail-body')).toHaveLength(0);
  });

  it('the email filter is sent after a pause and goes to the URL', async () => {
    await open('/admin/audit?page=2');
    await type('Part of an email', 'anna');
    expect(url()).toBe('/admin/audit?email=anna');
    expect(lastQuery()).toEqual({ actorEmail: 'anna', page: 0, size: 20 });
  });

  it('a target id is sent only when it is a whole UUID', async () => {
    await open();
    await type('UUID', '149ca121');
    expect(url()).toBe('/admin/audit');
    expect(el().textContent).toContain('Paste the whole id');

    await type('UUID', TARGET);
    expect(url()).toBe(`/admin/audit?target=${TARGET}`);
  });

  it('a transaction target links to its details', async () => {
    audit.mockReturnValue(
      of(pageOf([event(1, { action: 'TRANSACTION_POSTED', targetType: 'TRANSACTION' })])),
    );
    await open();
    expect(el().querySelector('.mat-column-target a')?.getAttribute('href')).toBe(
      `/admin/transactions/${TARGET}`,
    );
  });

  it('shows an error with Try again', async () => {
    audit.mockReturnValue(throwError(() => ({ code: 'INTERNAL_ERROR' }) as ProblemDetail));
    await open();
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('Something went wrong');
  });
});
