import { LedgerIntegrityDto, SystemAccountDto } from '../models';
import { fromGrosze, grosze } from '../../../shared/validators';
import { branchCashMoved } from './branch.mocks';
import { interestMoved } from './jobs.mocks';
import { isoNow, MockHandler, ok } from './mock-http';
import { mockIban } from './transactions.mocks';

// D15 until the backend has it (#298). The bank's own accounts with made-up balances; they
// move with the branch cash mock (D8/D9) and the interest jobs mock (D13/D14). The mock has no ledger to check, so the
// invariants always hold here: the FAIL view is covered by the unit tests.

const SYSTEM: Omit<SystemAccountDto, 'balance'>[] = [
  ['BANK_CASH', '9000000000000001', 'Bank cash'],
  ['BANK_INTEREST_EXPENSE', '9000000000000002', 'Interest expense'],
  ['BANK_TAX_LIABILITY', '9000000000000003', 'Tax liability'],
  ['BANK_FEE_INCOME', '9000000000000004', 'Fee income'],
].map(([systemCode, number, name]) => ({
  id: `mock-system-${number}`,
  systemCode: systemCode as SystemAccountDto['systemCode'],
  iban: mockIban(number),
  name,
  currency: 'PLN',
}));

/** Below zero is normal: the bank's accounts mirror the customers' money (docs/03 §9.2). */
const START: Record<string, string> = {
  BANK_CASH: '-48250.00',
  BANK_INTEREST_EXPENSE: '-312.47',
  BANK_TAX_LIABILITY: '59.37',
  BANK_FEE_INCOME: '0.00',
};

// GET /admin/ledger/integrity
export const ledgerIntegrity: MockHandler = (req) => {
  const { paid, withheld } = interestMoved();
  const moved: Record<string, number> = {
    BANK_CASH: branchCashMoved(),
    BANK_INTEREST_EXPENSE: -paid,
    BANK_TAX_LIABILITY: withheld,
  };
  const systemAccounts = SYSTEM.map((a) => ({
    ...a,
    balance: fromGrosze(grosze(START[a.systemCode]) + (moved[a.systemCode] ?? 0)),
  }));
  const body: LedgerIntegrityDto = {
    checkedAt: isoNow(),
    ok: true,
    totalBalance: '0.00',
    balancesMatchEntries: true,
    entriesBalanced: true,
    systemAccounts,
  };
  return ok(req, body);
};
