import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { LedgerIntegrityDto, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { formatMoney } from '../../../shared/pipes';
import { invariants, LedgerIntegrityPage } from './ledger-integrity-page';

const result = (extra: Partial<LedgerIntegrityDto> = {}): LedgerIntegrityDto => ({
  checkedAt: '2026-12-13T10:00:00Z',
  ok: true,
  totalBalance: '0.00',
  balancesMatchEntries: true,
  entriesBalanced: true,
  systemAccounts: [
    {
      id: 's-1',
      systemCode: 'BANK_CASH',
      iban: 'PL25999000129000000000000001',
      name: 'Bank cash',
      balance: '-48250.00',
      currency: 'PLN',
    },
    {
      id: 's-2',
      systemCode: 'BANK_TAX_LIABILITY',
      iban: 'PL95999000129000000000000003',
      name: 'Tax liability',
      balance: '59.37',
      currency: 'PLN',
    },
  ],
  ...extra,
});

describe('invariants', () => {
  it('gives (a)–(c) with their results', () => {
    expect(invariants(result()).map((r) => [r.key, r.ok])).toEqual([
      ['a', true],
      ['b', true],
      ['c', true],
    ]);
  });

  it('(a) fails when the total is not zero, (b) and (c) follow the flags', () => {
    const bad = invariants(
      result({ totalBalance: '-0.01', balancesMatchEntries: false, entriesBalanced: false }),
    );
    expect(bad.map((r) => r.ok)).toEqual([false, false, false]);
    expect(bad[0].value).toBe('-0.01');
  });
});

describe('LedgerIntegrityPage', () => {
  let fixture: ComponentFixture<LedgerIntegrityPage>;
  const check = vi.fn<() => Observable<LedgerIntegrityDto>>();

  function create() {
    TestBed.configureTestingModule({
      imports: [LedgerIntegrityPage],
      providers: [{ provide: AdminApi, useValue: { ledgerIntegrity: check } }],
    });
    fixture = TestBed.createComponent(LedgerIntegrityPage);
    fixture.detectChanges();
  }

  beforeEach(() => check.mockReset().mockReturnValue(of(result())));

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/[ \n]+/g, ' ') ?? '';

  it('shows OK, the three rules and the system accounts', () => {
    create();
    expect(el().querySelector('[role="status"] h2')?.textContent).toContain(
      'The books are balanced',
    );
    expect(el().querySelectorAll('.rules li')).toHaveLength(3);
    expect(el().querySelectorAll('.rules li.fail')).toHaveLength(0);
    const rows = el().querySelectorAll('.accounts tr.mat-mdc-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Bank cash');
    expect(rows[0].textContent).toContain(formatMoney('-48250.00'));
  });

  it('shows FAIL and which rule failed', () => {
    check.mockReturnValue(of(result({ ok: false, entriesBalanced: false })));
    create();
    expect(text()).toContain('Integrity check failed');
    const failed = el().querySelectorAll('.rules li.fail');
    expect(failed).toHaveLength(1);
    expect(failed[0].textContent).toContain('(c)');
    expect(failed[0].textContent).toContain('Failed');
  });

  it('"Check again" asks the server again and keeps the old result meanwhile', () => {
    create();
    const next = new Subject<LedgerIntegrityDto>();
    check.mockReturnValue(next);
    const button = el().querySelector<HTMLButtonElement>('.refresh')!;
    button.click();
    fixture.detectChanges();
    expect(check).toHaveBeenCalledTimes(2);
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Checking…');
    expect(el().querySelectorAll('.rules li')).toHaveLength(3); // still there

    next.next(result({ ok: false, totalBalance: '1.00' }));
    fixture.detectChanges();
    expect(text()).toContain('Integrity check failed');
    expect(button.disabled).toBe(false);
  });

  it('shows an error with Try again', () => {
    check.mockReturnValue(throwError(() => ({ code: 'INTERNAL_ERROR' }) as ProblemDetail));
    create();
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('Something went wrong');
  });
});
