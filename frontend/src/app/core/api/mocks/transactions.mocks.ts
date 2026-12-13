import {
  AdminPartyDto,
  LedgerEntryDto,
  AdminTransactionDto,
  Channel,
  PageResponse,
  TransactionStatus,
  TransactionType,
} from '../models';
import { MockHandler, notFound, ok } from './mock-http';

// D10/D11 until the backend has them (#296). The list is made up: about 40 transactions over the
// last two months, plus everything booked through the branch cash mock (D8/D9), newest first.
// Real transactions from the database are not in it.

const BANK = '99900012';

/** A valid Polish IBAN for a Trio Bank account number (16 digits). */
export function mockIban(accountNumber: string): string {
  const bban = BANK + accountNumber;
  // Check digits: 98 − (BBAN + "PL00" as digits) mod 97. P = 25, L = 21.
  let remainder = 0;
  for (const digit of `${bban}252100`) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return `PL${String(98 - remainder).padStart(2, '0')}${bban}`;
}

const party = (
  name: string,
  accountNumber: string,
  systemCode: AdminPartyDto['systemCode'] = null,
) => ({
  name,
  iban: mockIban(accountNumber),
  ownAccount: false,
  accountId: `mock-account-${accountNumber}`,
  systemCode,
});

const CUSTOMERS = [
  party('Anna Nowak', '1000000000000001'),
  party('Jan Kowalski', '1000000000000002'),
  party('Maria Wiśniewska', '1000000000000003'),
  party('Piotr Zieliński', '1000000000000004'),
];
const SAVINGS = party('Anna Nowak', '2000000000000001');
const BANK_CASH = party('Bank cash', '9000000000000001', 'BANK_CASH');
const INTEREST_EXPENSE = party('Interest expense', '9000000000000002', 'BANK_INTEREST_EXPENSE');
const TAX_LIABILITY = party('Tax liability', '9000000000000003', 'BANK_TAX_LIABILITY');

let transactions: AdminTransactionDto[] = [];
let counter = 0;

export function resetTransactionMocks(): void {
  counter = 0;
  transactions = seed();
}

/** The next reference, like TB202612130000000041. */
export function nextReference(at: string): string {
  counter += 1;
  return `TB${at.slice(0, 10).replaceAll('-', '')}${String(counter).padStart(10, '0')}`;
}

/** Called by the branch mock, so its operations show up in the search. */
export function rememberTransaction(transaction: AdminTransactionDto): void {
  transactions.unshift(transaction);
}

// One row per kind: who sends, who receives, how it was made.
const KINDS: {
  type: TransactionType;
  channel: Channel;
  title: string;
  parties: (i: number) => [AdminPartyDto, AdminPartyDto];
}[] = [
  {
    type: 'INTERNAL_TRANSFER',
    channel: 'WEB',
    title: 'Funds transfer',
    parties: (i) => [CUSTOMERS[i % 4], CUSTOMERS[(i + 1) % 4]],
  },
  {
    type: 'OWN_TRANSFER',
    channel: 'WEB',
    title: 'Own transfer',
    parties: () => [CUSTOMERS[0], SAVINGS],
  },
  {
    type: 'CASH_DEPOSIT',
    channel: 'ATM',
    title: 'ATM cash deposit',
    parties: (i) => [BANK_CASH, CUSTOMERS[i % 4]],
  },
  {
    type: 'CASH_WITHDRAWAL',
    channel: 'ATM',
    title: 'ATM cash withdrawal',
    parties: (i) => [CUSTOMERS[i % 4], BANK_CASH],
  },
  {
    type: 'CASH_DEPOSIT',
    channel: 'BRANCH',
    title: 'Branch cash deposit',
    parties: (i) => [BANK_CASH, CUSTOMERS[i % 4]],
  },
  {
    type: 'INTEREST',
    channel: 'SYSTEM',
    title: 'Interest capitalization',
    parties: () => [INTEREST_EXPENSE, SAVINGS],
  },
  {
    type: 'TAX',
    channel: 'SYSTEM',
    title: 'Interest tax 19%',
    parties: () => [SAVINGS, TAX_LIABILITY],
  },
];

function seed(): AdminTransactionDto[] {
  const now = Date.now();
  return Array.from({ length: 40 }, (_, i) => {
    const kind = KINDS[i % KINDS.length];
    // Every ~37 hours back, at different times of the day.
    const at = new Date(now - (i * 37 + 1) * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const [sender, recipient] = kind.parties(i);
    const amount =
      kind.channel === 'ATM'
        ? `${(i % 9) * 50 + 50}.00`
        : `${(i * 731) % 4000}.${String((i * 17) % 100).padStart(2, '0')}`;
    return {
      id: `mock-transaction-${40 - i}`,
      reference: '',
      type: kind.type,
      status: 'COMPLETED' as TransactionStatus,
      channel: kind.channel,
      amount: amount === '0.00' ? '12.50' : amount,
      currency: 'PLN',
      title: kind.title,
      sender,
      recipient,
      initiatedBy:
        kind.channel === 'SYSTEM'
          ? null
          : kind.channel === 'BRANCH'
            ? { userId: 'mock-admin', email: 'admin@triobank.local', role: 'ADMIN' as const }
            : {
                userId: `mock-user-${i % 4}`,
                email: 'customer@example.com',
                role: 'CUSTOMER' as const,
              },
      entries: [],
      createdAt: at,
      bookedAt: at,
    };
  })
    .map((t, i) => ({ ...t, entries: entriesOf(t, i) }))
    .reverse() // references go up with time
    .map((t) => ({ ...t, reference: nextReference(t.createdAt) }))
    .reverse();
}

/**
 * The two ledger entries: the sender is debited, the recipient credited (docs/03).
 * Made-up balances: customers somewhere in the thousands, the bank's own accounts below zero.
 */
function entriesOf(t: AdminTransactionDto, i: number): LedgerEntryDto[] {
  const balance = (p: AdminPartyDto, n: number) =>
    p.systemCode
      ? `-${(n * 9173) % 90000}.00`
      : `${(n * 2477) % 12000}.${String((n * 31) % 100).padStart(2, '0')}`;
  return [
    { party: t.sender, direction: 'DEBIT' as const, n: i + 1 },
    { party: t.recipient, direction: 'CREDIT' as const, n: i + 7 },
  ].map(({ party, direction, n }, k) => ({
    id: `${t.id}-entry-${k + 1}`,
    accountId: party.accountId,
    iban: party.iban ?? '',
    direction,
    amount: t.amount,
    balanceAfter: balance(party, n),
  }));
}

// GET /admin/transactions/:id, with both entries.
export const getTransaction: MockHandler = (req, { id }) => {
  const found = transactions.find((t) => t.id === id);
  return found ? ok(req, found) : notFound(req, 'Transaction');
};

// GET /admin/transactions. Filters as in docs/05 D10; IBAN and reference match exactly.
export const searchTransactions: MockHandler = (req) => {
  const p = req.params;
  const from = p.get('from');
  const to = p.get('to');
  const types = p.getAll('type') ?? [];
  const status = p.get('status');
  const channel = p.get('channel');
  const iban = p.get('iban')?.toUpperCase();
  const reference = p.get('reference')?.toUpperCase();
  const page = Math.max(Number(p.get('page') ?? 0), 0);
  const size = Math.min(Math.max(Number(p.get('size') ?? 20), 1), 100);

  const found = transactions.filter((t) => {
    const day = localDay(t.createdAt);
    return (
      (!from || day >= from) &&
      (!to || day <= to) &&
      (!types.length || types.includes(t.type)) &&
      (!status || t.status === status) &&
      (!channel || t.channel === channel) &&
      (!iban || t.sender.iban === iban || t.recipient.iban === iban) &&
      (!reference || t.reference === reference)
    );
  });
  const body: PageResponse<AdminTransactionDto> = {
    content: found.slice(page * size, (page + 1) * size).map((t) => ({ ...t, entries: [] })),
    page,
    size,
    totalElements: found.length,
    totalPages: Math.ceil(found.length / size),
  };
  return ok(req, body);
};

/** The day in the browser's time zone (the backend uses Warsaw; for a mock that's close enough). */
function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Last: seed() needs KINDS and the parties above.
resetTransactionMocks();
