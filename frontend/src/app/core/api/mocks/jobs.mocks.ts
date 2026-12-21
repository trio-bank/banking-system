import { HttpRequest } from '@angular/common/http';
import { AdminPartyDto, AdminTransactionDto, JobRunResponse } from '../models';
import { rememberAudit } from './audit.mocks';
import { isoNow, MockHandler, ok, validationError } from './mock-http';
import { mockIban, nextReference, rememberTransaction } from './transactions.mocks';

// D13/D14 until the backend has them (#294), following BR-21. Three savings accounts at 4%
// a year; the blocked one never accrues. Each account remembers the last day it accrued and
// the last month it was capitalized, so running the same date or month again does nothing.
// The interest and tax move the ledger mock (D15) and show up in the transaction search.

interface Savings {
  party: AdminPartyDto;
  balance: number; // grosze
  active: boolean;
  /** Accrued since the last capitalization, in millionths of a złoty (BR-21: 6 decimals). */
  accrued: number;
  lastAccrualDate: string | null;
  lastCapitalizedMonth: string | null;
}

const RATE = 4; // % a year

let accounts: Savings[] = [];
let paid = 0; // interest paid out, grosze
let withheld = 0; // tax withheld, grosze
let runs = 0;

export function resetJobMocks(): void {
  const savings = (name: string, number: string, balance: number, active = true): Savings => ({
    party: {
      name,
      iban: mockIban(number),
      ownAccount: false,
      accountId: `mock-account-${number}`,
      systemCode: null,
    },
    balance,
    active,
    accrued: 0,
    lastAccrualDate: null,
    lastCapitalizedMonth: null,
  });
  accounts = [
    savings('Anna Nowak', '2000000000000001', 1_000_000),
    savings('Jan Kowalski', '2000000000000002', 2_500_000),
    savings('Maria Wiśniewska', '2000000000000003', 400_000, false),
  ];
  paid = 0;
  withheld = 0;
  runs = 0;
}

/** For the ledger mock: what the jobs took from Interest expense and put on Tax liability. */
export function interestMoved(): { paid: number; withheld: number } {
  return { paid, withheld };
}

/** Rounds half to even, like BigDecimal HALF_EVEN: 2.5 → 2, 3.5 → 4. */
function halfEven(value: number): number {
  const down = Math.floor(value);
  const rest = value - down;
  if (Math.abs(rest - 0.5) < 1e-9) {
    return down % 2 === 0 ? down : down + 1;
  }
  return Math.round(value);
}

const money = (g: number) => `${Math.floor(g / 100)}.${String(g % 100).padStart(2, '0')}`;

function result(
  job: JobRunResponse['job'],
  parameter: string,
  startedAt: string,
  processedAccounts: number,
  transactionsCreated: number,
): JobRunResponse {
  return {
    job,
    parameter,
    processedAccounts,
    skippedAccounts: accounts.length - processedAccounts,
    transactionsCreated,
    startedAt,
    finishedAt: isoNow(),
  };
}

// POST /admin/jobs/interest-accrual?date=2026-12-12
export const interestAccrual: MockHandler = (req) => {
  const date = param(req, 'date', /^\d{4}-\d{2}-\d{2}$/);
  if (!date) {
    return validationError(req, 'date', 'INVALID_DATE', 'Use the yyyy-MM-dd format.');
  }
  const startedAt = isoNow();
  let processed = 0;
  let total = 0;
  for (const a of accounts) {
    // Skipped: not active, or this day (or a later one) is already done.
    if (!a.active || (a.lastAccrualDate !== null && a.lastAccrualDate >= date)) {
      continue;
    }
    const day = Math.round((a.balance * 10_000 * RATE) / 100 / 365); // millionths
    a.accrued += day;
    a.lastAccrualDate = date;
    total += day;
    processed += 1;
  }
  remember('INTEREST_ACCRUAL_RUN', { date, accounts: processed, total: (total / 1e6).toFixed(6) });
  return ok(req, result('INTEREST_ACCRUAL', date, startedAt, processed, 0));
};

// POST /admin/jobs/interest-capitalization?month=2026-11
export const interestCapitalization: MockHandler = (req) => {
  const month = param(req, 'month', /^\d{4}-(0[1-9]|1[0-2])$/);
  if (!month) {
    return validationError(req, 'month', 'INVALID_MONTH', 'Use the yyyy-MM format.');
  }
  const startedAt = isoNow();
  let processed = 0;
  let created = 0;
  for (const a of accounts) {
    if (!a.active || (a.lastCapitalizedMonth !== null && a.lastCapitalizedMonth >= month)) {
      continue;
    }
    const gross = halfEven(a.accrued / 10_000);
    if (gross > 0) {
      const tax = halfEven((gross * 19) / 100);
      a.balance += gross - tax;
      paid += gross;
      withheld += tax;
      rememberTransaction(posted('INTEREST', month, gross, INTEREST_EXPENSE, a.party));
      rememberTransaction(posted('TAX', month, tax, a.party, TAX_LIABILITY));
      created += 2;
    }
    a.accrued = 0; // the rounding remainder is dropped (BR-21)
    a.lastCapitalizedMonth = month;
    processed += 1;
  }
  remember('INTEREST_CAPITALIZATION_RUN', { month, accounts: processed, transactions: created });
  return ok(req, result('INTEREST_CAPITALIZATION', month, startedAt, processed, created));
};

function param(req: HttpRequest<unknown>, name: string, format: RegExp): string | null {
  const value = req.params.get(name) ?? '';
  return format.test(value) ? value : null;
}

function remember(action: string, details: Record<string, unknown>): void {
  runs += 1;
  rememberAudit(action, ['JOB', `mock-job-${runs}`], details);
}

const system = (name: string, number: string, systemCode: AdminPartyDto['systemCode']) => ({
  name,
  iban: mockIban(number),
  ownAccount: false,
  accountId: `mock-account-${number}`,
  systemCode,
});
const INTEREST_EXPENSE = system('Interest expense', '9000000000000002', 'BANK_INTEREST_EXPENSE');
const TAX_LIABILITY = system('Tax liability', '9000000000000003', 'BANK_TAX_LIABILITY');

function posted(
  type: 'INTEREST' | 'TAX',
  month: string,
  amount: number,
  sender: AdminPartyDto,
  recipient: AdminPartyDto,
): AdminTransactionDto {
  const now = isoNow();
  const id = `mock-job-${runs}-${type}-${sender.accountId}-${recipient.accountId}`;
  // Only the shape matters here: the balances after are not tracked for system accounts.
  const entry = (k: number, party: AdminPartyDto, direction: 'DEBIT' | 'CREDIT') => ({
    id: `${id}-${k}`,
    accountId: party.accountId,
    iban: party.iban ?? '',
    direction,
    amount: money(amount),
    balanceAfter: '0.00',
  });
  return {
    id,
    reference: nextReference(now),
    type,
    status: 'COMPLETED',
    channel: 'SYSTEM',
    amount: money(amount),
    currency: 'PLN',
    title: type === 'INTEREST' ? `Interest capitalization ${month}` : `Interest tax 19% ${month}`,
    sender,
    recipient,
    initiatedBy: null,
    entries: [entry(1, sender, 'DEBIT'), entry(2, recipient, 'CREDIT')],
    createdAt: now,
    bookedAt: now,
  };
}

resetJobMocks();
