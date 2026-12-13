import { HttpRequest } from '@angular/common/http';
import { blockAccount, resetAdminMocks, unblockAccount } from './admin.mocks';
import { auditEvents, resetAuditMocks } from './audit.mocks';
import { branchDeposit, branchWithdrawal, resetBranchMocks } from './branch.mocks';
import { interestAccrual, interestCapitalization, resetJobMocks } from './jobs.mocks';
import { ledgerIntegrity } from './ledger.mocks';
import { getTransaction, resetTransactionMocks, searchTransactions } from './transactions.mocks';
import { MockHandler, MockResult, unauthenticated } from './mock-http';

// Loaded lazily by the mock interceptor, so this file and the mock data are not in the
// first-load bundle.

// One line per endpoint the backend doesn't have yet. `:id` matches any path part.
// Remove the line when the real endpoint is merged into develop (docs/05 §8).
const MOCKS: Record<string, MockHandler> = {
  'POST /admin/accounts/:id/block': blockAccount, // #295
  'POST /admin/accounts/:id/unblock': unblockAccount, // #295
  'POST /admin/branch/deposits': branchDeposit, // #299
  'POST /admin/branch/withdrawals': branchWithdrawal, // #299
  'GET /admin/transactions': searchTransactions, // #296
  'GET /admin/transactions/:id': getTransaction, // #296
  'GET /admin/audit-events': auditEvents, // #297
  'POST /admin/jobs/interest-accrual': interestAccrual, // #294
  'POST /admin/jobs/interest-capitalization': interestCapitalization, // #294
  'GET /admin/ledger/integrity': ledgerIntegrity, // #298
};

/** Forgets what the mocks changed. For tests. */
export function resetMocks(): void {
  resetAdminMocks();
  resetBranchMocks();
  resetTransactionMocks();
  resetAuditMocks();
  resetJobMocks();
}

/**
 * 'POST', '/admin/accounts/7d1e/block' → a function that answers it like
 * 'POST /admin/accounts/:id/block' with { id: '7d1e' }. `null` = not mocked.
 */
export function findMock(
  method: string,
  path: string,
): ((req: HttpRequest<unknown>) => MockResult) | null {
  const parts = path.split('/');
  for (const [route, handler] of Object.entries(MOCKS)) {
    const [routeMethod, routePath] = route.split(' ');
    const routeParts = routePath.split('/');
    if (routeMethod !== method || routeParts.length !== parts.length) {
      continue;
    }
    const params: Record<string, string> = {};
    const same = routeParts.every((part, i) => {
      if (part.startsWith(':')) {
        params[part.slice(1)] = decodeURIComponent(parts[i]);
        return parts[i] !== '';
      }
      return part === parts[i];
    });
    if (same) {
      // All mocked endpoints need a login, like the backend; the token itself isn't checked.
      return (req) =>
        req.headers.has('Authorization') ? handler(req, params) : unauthenticated(req);
    }
  }
  return null;
}
