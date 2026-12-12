import { AccountDto } from './account.models';
import { CustomerProfileDto } from './auth.models';
import {
  Channel,
  EntryDirection,
  IsoDate,
  IsoDateTime,
  Money,
  Role,
  SystemAccountCode,
  TransactionStatus,
  TransactionType,
  UserStatus,
  Uuid,
} from './common.models';
import { PartyDto, TransactionDto } from './payment.models';

// D1 GET /admin/customers
export interface AdminCustomerSummaryDto {
  customerId: Uuid;
  userId: Uuid;
  customerNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  userStatus: UserStatus;
  accountsCount: number;
  createdAt: IsoDateTime;
}

/** Query params of D1. Without `query` the backend lists all customers. */
export interface AdminCustomerQuery {
  query?: string; // name, email, customer number or PESEL; 2–100 chars
  userStatus?: UserStatus;
  page?: number;
  size?: number;
}

// D3–D5 response, also inside D2
export interface AdminUserDto {
  id: Uuid;
  email: string;
  role: Role;
  status: UserStatus;
  statusReason: string | null;
  failedLoginAttempts: number;
  lockedUntil: IsoDateTime | null;
  lastLoginAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

// D6, D7 response, also inside D2
export interface AdminAccountDto extends AccountDto {
  customerId: Uuid;
  statusReason: string | null;
}

// D2 GET /admin/customers/{customerId}
export interface AdminCustomerDetailsDto {
  customer: CustomerProfileDto & { pesel: string }; // full PESEL for admin
  user: AdminUserDto;
  accounts: AdminAccountDto[]; // blocked ones too
}

// D3–D7. The reason is required (5–255 chars) for block, optional for unblock and unlock.
export interface StatusChangeRequest {
  reason?: string | null;
}

// D8 POST /admin/branch/deposits, D9 POST /admin/branch/withdrawals
export interface BranchCashRequest {
  iban: string;
  amount: Money;
  title?: string | null;
  currency?: string | null;
}

export interface LedgerEntryDto {
  id: Uuid;
  accountId: Uuid;
  iban: string;
  direction: EntryDirection;
  amount: Money;
  balanceAfter: Money;
}

export interface AdminPartyDto extends PartyDto {
  accountId: Uuid;
  systemCode: SystemAccountCode | null; // set for the bank's own accounts
}

// D8–D11
export interface AdminTransactionDto extends Omit<TransactionDto, 'sender' | 'recipient'> {
  sender: AdminPartyDto;
  recipient: AdminPartyDto;
  initiatedBy: { userId: Uuid; email: string; role: Role } | null; // null for system jobs
  entries: LedgerEntryDto[]; // empty in the D10 list, both entries in D11
}

/** Query params of D10. Leave a filter out to get everything. */
export interface AdminTransactionQuery {
  from?: IsoDate;
  to?: IsoDate;
  type?: readonly TransactionType[]; // sent as ?type=A&type=B
  status?: TransactionStatus;
  channel?: Channel;
  iban?: string;
  reference?: string;
  page?: number;
  size?: number;
}

// D12 GET /admin/audit-events, newest first
export interface AuditEventDto {
  id: Uuid;
  occurredAt: IsoDateTime;
  actorUserId: Uuid | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string; // "USER_BLOCKED", "LOGIN_FAILED"…
  targetType: string | null;
  targetId: Uuid | null;
  ipAddress: string | null;
  details: Record<string, unknown> | null;
}

/** Query params of D12. */
export interface AuditEventQuery {
  from?: IsoDate;
  to?: IsoDate;
  action?: readonly string[]; // sent as ?action=A&action=B
  actorEmail?: string;
  targetId?: Uuid;
  page?: number;
  size?: number;
}

// D13, D14. Only in the local and demo profiles, elsewhere 404 FEATURE_DISABLED.
export interface JobRunResponse {
  job: 'INTEREST_ACCRUAL' | 'INTEREST_CAPITALIZATION';
  parameter: string; // the date or month it ran for
  processedAccounts: number;
  skippedAccounts: number;
  transactionsCreated: number;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime;
}

export interface SystemAccountDto {
  id: Uuid;
  systemCode: SystemAccountCode;
  iban: string;
  name: string;
  balance: Money;
  currency: string;
}

// D15 GET /admin/ledger/integrity
export interface LedgerIntegrityDto {
  checkedAt: IsoDateTime;
  ok: boolean;
  totalBalance: Money; // must be "0.00"
  balancesMatchEntries: boolean;
  entriesBalanced: boolean;
  systemAccounts: SystemAccountDto[];
}
