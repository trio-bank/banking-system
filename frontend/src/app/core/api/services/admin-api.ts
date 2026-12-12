import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../../environments/environment';
import {
  AdminAccountDto,
  AdminCustomerDetailsDto,
  AdminCustomerQuery,
  AdminCustomerSummaryDto,
  AdminTransactionDto,
  AdminTransactionQuery,
  AdminUserDto,
  AuditEventDto,
  AuditEventQuery,
  BranchCashRequest,
  IsoDate,
  JobRunResponse,
  LedgerIntegrityDto,
  PageResponse,
  StatusChangeRequest,
  Uuid,
} from '../models';
import { withoutUnset } from '../query-params';

/**
 * Admin back office: D1–D15. Only HTTP calls, no UI logic.
 *
 * Branch cash (D8, D9) moves money, so like the ATM it needs one `idempotencyKey` per
 * operation, sent again on retry (BR-18).
 */
@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/admin`;

  // ---- Customers and users (D1–D5) ----

  searchCustomers(query: AdminCustomerQuery = {}) {
    return this.http.get<PageResponse<AdminCustomerSummaryDto>>(`${this.url}/customers`, {
      params: withoutUnset(query),
    });
  }

  getCustomer(customerId: Uuid) {
    return this.http.get<AdminCustomerDetailsDto>(`${this.url}/customers/${customerId}`);
  }

  // Block needs a reason; unblock and unlock don't.
  blockUser(userId: Uuid, request: { reason: string }) {
    return this.http.post<AdminUserDto>(`${this.url}/users/${userId}/block`, request);
  }

  unblockUser(userId: Uuid, request: StatusChangeRequest = {}) {
    return this.http.post<AdminUserDto>(`${this.url}/users/${userId}/unblock`, request);
  }

  unlockUser(userId: Uuid, request: StatusChangeRequest = {}) {
    return this.http.post<AdminUserDto>(`${this.url}/users/${userId}/unlock`, request);
  }

  // ---- Accounts (D6, D7) ----

  blockAccount(accountId: Uuid, request: { reason: string }) {
    return this.http.post<AdminAccountDto>(`${this.url}/accounts/${accountId}/block`, request);
  }

  unblockAccount(accountId: Uuid, request: StatusChangeRequest = {}) {
    return this.http.post<AdminAccountDto>(`${this.url}/accounts/${accountId}/unblock`, request);
  }

  // ---- Branch cash (D8, D9) ----

  branchDeposit(request: BranchCashRequest, idempotencyKey: string) {
    return this.http.post<AdminTransactionDto>(`${this.url}/branch/deposits`, request, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  branchWithdrawal(request: BranchCashRequest, idempotencyKey: string) {
    return this.http.post<AdminTransactionDto>(`${this.url}/branch/withdrawals`, request, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  // ---- Transactions and audit (D10–D12) ----

  // `entries` is empty in the list; open one transaction to see them
  searchTransactions(query: AdminTransactionQuery = {}) {
    return this.http.get<PageResponse<AdminTransactionDto>>(`${this.url}/transactions`, {
      params: withoutUnset(query),
    });
  }

  getTransaction(transactionId: Uuid) {
    return this.http.get<AdminTransactionDto>(`${this.url}/transactions/${transactionId}`);
  }

  auditEvents(query: AuditEventQuery = {}) {
    return this.http.get<PageResponse<AuditEventDto>>(`${this.url}/audit-events`, {
      params: withoutUnset(query),
    });
  }

  // ---- Demo interest jobs (D13, D14) and ledger (D15) ----

  runInterestAccrual(date: IsoDate) {
    return this.http.post<JobRunResponse>(`${this.url}/jobs/interest-accrual`, null, {
      params: { date },
    });
  }

  // month as "2026-10"
  runInterestCapitalization(month: string) {
    return this.http.post<JobRunResponse>(`${this.url}/jobs/interest-capitalization`, null, {
      params: { month },
    });
  }

  ledgerIntegrity() {
    return this.http.get<LedgerIntegrityDto>(`${this.url}/ledger/integrity`);
  }
}
