import { HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { AdminTransactionDto, BranchCashRequest } from '../models';
import {
  checkAmount,
  checkIban,
  fromGrosze,
  grosze,
  normalizeIban,
} from '../../../shared/validators';
import { isoNow, MockHandler, notFound, ok, problem, validationError } from './mock-http';
import { rememberAudit } from './audit.mocks';
import { nextReference, rememberTransaction } from './transactions.mocks';

// D8/D9 until the backend has them (#299). There is no endpoint to find an account by IBAN,
// so the mock can't know the real owner or balance: every valid Trio Bank IBAN is
// "Mock customer" with 5 000.00 zł at the start. Nothing is booked in the real database.

const START_BALANCE = grosze('5000.00');
const BANK_CODE = '99900012';
const BANK_CASH_IBAN = 'PL25999000129000000000000001';

const balances = new Map<string, number>();
/** Idempotency-Key → the request it came with and the answer (BR-18). */
const sent = new Map<string, { request: string; answer: AdminTransactionDto }>();
let counter = 0;
/** Cash in the bank's tills: a deposit takes it below zero, a withdrawal brings it back (grosze). */
let cashMoved = 0;

/** For the ledger mock (D15): how much the branch operations moved Bank cash. */
export function branchCashMoved(): number {
  return cashMoved;
}

export function resetBranchMocks(): void {
  balances.clear();
  sent.clear();
  counter = 0;
  cashMoved = 0;
}

type Kind = 'deposit' | 'withdrawal';

function cash(kind: Kind): MockHandler {
  return (req) => {
    const key = req.headers.get('Idempotency-Key');
    if (!key) {
      return problem(req, 400, 'IDEMPOTENCY_KEY_MISSING', 'Idempotency key missing', '');
    }
    const body = (req.body ?? {}) as BranchCashRequest;
    const request = JSON.stringify([kind, body]);
    const earlier = sent.get(key);
    if (earlier) {
      // Same key and data → the first answer again, with 200. Other data → 409.
      return earlier.request === request
        ? ok(req, earlier.answer)
        : problem(req, 409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key reused', '');
    }
    const result = book(req, kind, body);
    if ('answer' in result) {
      sent.set(key, { request, answer: result.answer });
      return ok(req, result.answer, 201);
    }
    return result.error;
  };
}

type Booked = { answer: AdminTransactionDto } | { error: HttpErrorResponse };

function book(req: HttpRequest<unknown>, kind: Kind, body: BranchCashRequest): Booked {
  const iban = normalizeIban(body.iban ?? '');
  const ibanError = checkIban(iban);
  if (ibanError) {
    return { error: validationError(req, 'iban', ibanError, '') };
  }
  const amountError = checkAmount(body.amount ?? '');
  if (amountError) {
    return { error: validationError(req, 'amount', amountError, '') };
  }
  // BR-19: branch limits are 0.01–100 000.00.
  if (checkAmount(body.amount, { min: 0.01, max: 100_000 })) {
    return {
      error: problem(req, 422, 'CASH_AMOUNT_INVALID', 'Cash amount invalid', ''),
    };
  }
  // Another bank, or a number that isn't a customer account here.
  if (iban.slice(4, 12) !== BANK_CODE) {
    return { error: notFound(req, 'Account') };
  }
  // The bank's own accounts (9000…) can't take cash from a teller.
  if (iban[12] === '9') {
    return {
      error: problem(
        req,
        422,
        'OPERATION_NOT_ALLOWED_FOR_ACCOUNT',
        'Operation not allowed',
        'Not a customer account.',
      ),
    };
  }

  const amount = grosze(body.amount);
  const before = balances.get(iban) ?? START_BALANCE;
  if (kind === 'withdrawal' && amount > before) {
    return {
      error: problem(req, 422, 'INSUFFICIENT_FUNDS', 'Insufficient funds', ''),
    };
  }
  const after = kind === 'deposit' ? before + amount : before - amount;
  balances.set(iban, after);
  cashMoved += kind === 'deposit' ? -amount : amount;
  const answer = transaction(kind, iban, body, after);
  rememberTransaction(answer); // so the D10 search mock shows it too
  rememberAudit('TRANSACTION_POSTED', ['TRANSACTION', answer.id], {
    reference: answer.reference,
    type: answer.type,
    channel: answer.channel,
    amount: answer.amount,
  });
  return { answer };
}

function transaction(
  kind: Kind,
  iban: string,
  body: BranchCashRequest,
  balanceAfter: number,
): AdminTransactionDto {
  counter += 1;
  const now = isoNow();
  const amount = fromGrosze(grosze(body.amount));
  const customer = {
    name: 'Mock customer',
    iban,
    ownAccount: false,
    accountId: `mock-account-${iban.slice(-4)}`,
    systemCode: null,
  };
  const bankCash = {
    name: 'Bank cash',
    iban: BANK_CASH_IBAN,
    ownAccount: false,
    accountId: 'mock-bank-cash',
    systemCode: 'BANK_CASH' as const,
  };
  const deposit = kind === 'deposit';
  const title = body.title?.trim() || (deposit ? 'Branch cash deposit' : 'Branch cash withdrawal');
  const id = `mock-branch-${counter}`;
  return {
    id,
    reference: nextReference(now),
    type: deposit ? 'CASH_DEPOSIT' : 'CASH_WITHDRAWAL',
    status: 'COMPLETED',
    channel: 'BRANCH',
    amount,
    currency: 'PLN',
    title,
    sender: deposit ? bankCash : customer,
    recipient: deposit ? customer : bankCash,
    initiatedBy: { userId: 'mock-admin', email: 'admin@triobank.local', role: 'ADMIN' },
    // Only the customer's balance is known; the bank cash line is just for the shape.
    entries: [
      {
        id: `${id}-1`,
        accountId: customer.accountId,
        iban,
        direction: deposit ? 'CREDIT' : 'DEBIT',
        amount,
        balanceAfter: fromGrosze(balanceAfter),
      },
      {
        id: `${id}-2`,
        accountId: bankCash.accountId,
        iban: BANK_CASH_IBAN,
        direction: deposit ? 'DEBIT' : 'CREDIT',
        amount,
        balanceAfter: '0.00',
      },
    ],
    createdAt: now,
    bookedAt: now,
  };
}

// POST /admin/branch/deposits, POST /admin/branch/withdrawals
export const branchDeposit = cash('deposit');
export const branchWithdrawal = cash('withdrawal');
