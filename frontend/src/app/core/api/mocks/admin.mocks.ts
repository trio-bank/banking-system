import { HttpRequest } from '@angular/common/http';
import { AccountStatus, AdminAccountDto, StatusChangeRequest } from '../models';
import { rememberAudit } from './audit.mocks';
import { MockHandler, ok, problem, validationError } from './mock-http';

// D6/D7 until the backend has them (#295). The accounts themselves come from the real D2,
// so this mock only remembers the status it set. The answer has the fields the page takes
// from it (id, status, statusReason); the rest stays as D2 gave it. After F5 the real
// status is back: nothing is saved.

const changed = new Map<string, { status: AccountStatus; statusReason: string | null }>();

export function resetAdminMocks(): void {
  changed.clear();
}

const REASON_MIN = 5;
const REASON_MAX = 255;

function reasonOf(req: HttpRequest<unknown>): string | null {
  const reason = (req.body as StatusChangeRequest | null)?.reason?.trim();
  return reason ? reason : null;
}

function badReason(req: HttpRequest<unknown>, reason: string | null) {
  if (reason !== null && (reason.length < REASON_MIN || reason.length > REASON_MAX)) {
    return validationError(
      req,
      'reason',
      reason.length < REASON_MIN ? 'TOO_SHORT' : 'TOO_LONG',
      '',
    );
  }
  return null;
}

function answer(
  req: HttpRequest<unknown>,
  id: string,
  status: AccountStatus,
  reason: string | null,
) {
  changed.set(id, { status, statusReason: reason });
  rememberAudit(status === 'BLOCKED' ? 'ACCOUNT_BLOCKED' : 'ACCOUNT_UNBLOCKED', ['ACCOUNT', id], {
    reason,
  });
  const body: Partial<AdminAccountDto> = { id, status, statusReason: reason };
  return ok(req, body);
}

const invalidTransition = (req: HttpRequest<unknown>, action: string, status: AccountStatus) =>
  problem(
    req,
    409,
    'INVALID_STATE_TRANSITION',
    'Invalid state transition',
    `Cannot ${action} an account with status ${status}.`,
  );

// POST /admin/accounts/:id/block. Only what the mock itself changed can be checked.
export const blockAccount: MockHandler = (req, { id }) => {
  const reason = reasonOf(req);
  if (reason === null) {
    return validationError(req, 'reason', 'REQUIRED', 'Enter a reason.');
  }
  const status = changed.get(id)?.status;
  if (status && status !== 'ACTIVE') {
    return invalidTransition(req, 'block', status);
  }
  return badReason(req, reason) ?? answer(req, id, 'BLOCKED', reason);
};

// POST /admin/accounts/:id/unblock
export const unblockAccount: MockHandler = (req, { id }) => {
  const reason = reasonOf(req);
  const status = changed.get(id)?.status;
  if (status && status !== 'BLOCKED') {
    return invalidTransition(req, 'unblock', status);
  }
  return badReason(req, reason) ?? answer(req, id, 'ACTIVE', reason);
};
