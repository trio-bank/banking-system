import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { JobRunResponse, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { InterestJobs, jobPeriod, nothingChanged, pastMonths } from './interest-jobs';

const run = (extra: Partial<JobRunResponse> = {}): JobRunResponse => ({
  job: 'INTEREST_ACCRUAL',
  parameter: '2026-12-12',
  processedAccounts: 2,
  skippedAccounts: 1,
  transactionsCreated: 0,
  startedAt: '2026-12-13T10:00:00Z',
  finishedAt: '2026-12-13T10:00:01Z',
  ...extra,
});

describe('interest job helpers', () => {
  it('offers the finished months, newest first, across the new year', () => {
    const months = pastMonths(new Date(2026, 0, 15), 3);
    expect(months).toEqual([
      { value: '2025-12', label: 'December 2025' },
      { value: '2025-11', label: 'November 2025' },
      { value: '2025-10', label: 'October 2025' },
    ]);
  });

  it('shows the day or the month the job ran for', () => {
    expect(jobPeriod(run())).toBe('12.12.2026');
    expect(jobPeriod(run({ job: 'INTEREST_CAPITALIZATION', parameter: '2026-11' }))).toBe(
      'November 2026',
    );
  });

  it('a run that processed nothing changed nothing', () => {
    expect(nothingChanged(run())).toBe(false);
    expect(nothingChanged(run({ processedAccounts: 0, skippedAccounts: 3 }))).toBe(true);
  });
});

describe('InterestJobs', () => {
  let fixture: ComponentFixture<InterestJobs>;
  const accrual = vi.fn<(date: string) => Observable<JobRunResponse>>();
  const capitalization = vi.fn<(month: string) => Observable<JobRunResponse>>();
  const ran = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 12));
    accrual.mockReset().mockReturnValue(of(run()));
    capitalization.mockReset();
    ran.mockReset();
    TestBed.configureTestingModule({
      imports: [InterestJobs],
      providers: [
        {
          provide: AdminApi,
          useValue: { runInterestAccrual: accrual, runInterestCapitalization: capitalization },
        },
      ],
    });
    fixture = TestBed.createComponent(InterestJobs);
    fixture.componentRef.instance.ran.subscribe(ran);
    fixture.detectChanges();
  });

  afterEach(() => vi.useRealTimers());

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/[ \n]+/g, ' ') ?? '';
  const button = (label: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(label),
    )!;
  /** "Processed 2 · Skipped 1 · Transactions 0" from the result's stats. */
  const stats = () =>
    [...el().querySelectorAll('.stats > div')]
      .map((d) => `${d.querySelector('dt')?.textContent} ${d.querySelector('dd')?.textContent}`)
      .join(' · ');
  const click = (label: string) => {
    button(label).click();
    fixture.detectChanges();
  };

  it('starts with yesterday and the last finished month', () => {
    fixture.detectChanges(); // the select shows its label one round later
    expect(el().querySelector<HTMLInputElement>('input')?.value).toBe('12.12.2026');
    expect(el().querySelector('.mat-mdc-select-value')?.textContent).toContain('November 2026');
  });

  it('runs accrual for the picked day, shows the result and tells the page', () => {
    click('Run accrual');
    expect(accrual).toHaveBeenCalledWith('2026-12-12');
    expect(text()).toContain('Done for 12.12.2026');
    expect(stats()).toBe('Processed 2 · Skipped 1 · Transactions 0');
    expect(ran).toHaveBeenCalledTimes(1);
  });

  it('a second run for the same day says nothing changed, with no error (US-23)', () => {
    accrual.mockReturnValue(of(run({ processedAccounts: 0, skippedAccounts: 3 })));
    click('Run accrual');
    expect(text()).toContain('Already done for 12.12.2026: nothing changed');
    expect(el().querySelector('.error')).toBeNull();
  });

  it('runs capitalization for the picked month', () => {
    capitalization.mockReturnValue(
      of(run({ job: 'INTEREST_CAPITALIZATION', parameter: '2026-11', transactionsCreated: 4 })),
    );
    click('Run capitalization');
    expect(capitalization).toHaveBeenCalledWith('2026-11');
    expect(text()).toContain('Done for November 2026');
    expect(stats()).toContain('Transactions 4');
  });

  it('one job at a time: both buttons wait while one runs', () => {
    const pending = new Subject<JobRunResponse>();
    accrual.mockReturnValue(pending);
    click('Run accrual');
    expect(button('Running…').disabled).toBe(true);
    expect(button('Run capitalization').disabled).toBe(true);
    pending.next(run());
    fixture.detectChanges();
    expect(button('Run capitalization').disabled).toBe(false);
  });

  it('hides the panel when the server has no demo jobs (FEATURE_DISABLED)', () => {
    accrual.mockReturnValue(throwError(() => ({ code: 'FEATURE_DISABLED' }) as ProblemDetail));
    click('Run accrual');
    expect(el().querySelector('section')).toBeNull();
    expect(text()).toContain('only in the demo environment');
    expect(ran).not.toHaveBeenCalled();
  });

  it('shows other errors under the job', () => {
    accrual.mockReturnValue(throwError(() => ({ code: 'INTERNAL_ERROR' }) as ProblemDetail));
    click('Run accrual');
    expect(el().querySelector('.error')?.textContent).toContain('Something went wrong');
    expect(el().querySelector('section')).not.toBeNull();
  });
});
