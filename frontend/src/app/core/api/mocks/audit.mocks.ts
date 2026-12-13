import { AuditEventDto, PageResponse } from '../models';
import { localDay, MockHandler, ok } from './mock-http';

// D12 until the backend has it (#297). About 50 made-up events over the last weeks, plus what
// the other mocks do (account block/unblock, branch cash), newest first. Read-only.

let events: AuditEventDto[] = [];
let counter = 0;

const ADMIN = { actorUserId: 'mock-admin', actorEmail: 'admin@triobank.local', actorRole: 'ADMIN' };
const CUSTOMERS = [
  { actorUserId: 'mock-user-1', actorEmail: 'anna.demo@example.com', actorRole: 'CUSTOMER' },
  { actorUserId: 'mock-user-2', actorEmail: 'jan.kowalski@example.com', actorRole: 'CUSTOMER' },
  { actorUserId: 'mock-user-3', actorEmail: 'maria.w@example.com', actorRole: 'CUSTOMER' },
];
const SYSTEM = { actorUserId: null, actorEmail: null, actorRole: 'SYSTEM' };

type Actor = Pick<AuditEventDto, 'actorUserId' | 'actorEmail' | 'actorRole'>;

/** A made-up UUID that stays the same for the same number. */
const mockUuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function event(
  at: string,
  actor: Actor,
  action: string,
  target: [string, string] | null,
  details: Record<string, unknown> | null,
): AuditEventDto {
  counter += 1;
  return {
    id: mockUuid(900_000 + counter),
    occurredAt: at,
    ...actor,
    action,
    targetType: target?.[0] ?? null,
    targetId: target?.[1] ?? null,
    ipAddress: actor.actorRole === 'SYSTEM' ? null : `192.168.1.${10 + (counter % 40)}`,
    details,
  };
}

/** Called by the other mocks, so what the admin does shows up in the log. */
export function rememberAudit(
  action: string,
  target: [string, string] | null,
  details: Record<string, unknown> | null,
): void {
  const at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  events.unshift(event(at, ADMIN, action, target, details));
}

export function resetAuditMocks(): void {
  counter = 0;
  events = seed();
}

// One per line: what happened, by whom, to what. `i` makes the details differ a bit.
const KINDS: ((
  i: number,
) => [Actor, string, [string, string] | null, Record<string, unknown> | null])[] = [
  (i) => [CUSTOMERS[i % 3], 'LOGIN_SUCCEEDED', ['USER', CUSTOMERS[i % 3].actorUserId], null],
  (i) => [
    { ...SYSTEM, actorRole: null, actorEmail: `wrong${i}@example.com` },
    'LOGIN_FAILED',
    null,
    { reason: 'UNKNOWN_EMAIL' },
  ],
  (i) => [
    CUSTOMERS[i % 3],
    'LOGIN_FAILED',
    ['USER', CUSTOMERS[i % 3].actorUserId],
    { reason: 'BAD_PASSWORD', failedAttempts: (i % 4) + 1 },
  ],
  (i) => [
    CUSTOMERS[i % 3],
    'TRANSACTION_POSTED',
    ['TRANSACTION', mockUuid(500 + i)],
    {
      reference: `TB2026120${(i % 9) + 1}00000000${String(i).padStart(2, '0')}`,
      type: 'INTERNAL_TRANSFER',
      amount: `${(i * 37) % 900}.00`,
    },
  ],
  (i) => [
    CUSTOMERS[i % 3],
    'ACCOUNT_RENAMED',
    ['ACCOUNT', mockUuid(300 + (i % 3))],
    { from: 'Personal account', to: 'Daily expenses' },
  ],
  (i) => [CUSTOMERS[i % 3], 'LOGOUT', ['USER', CUSTOMERS[i % 3].actorUserId], null],
  (i) => [
    ADMIN,
    'USER_BLOCKED',
    ['USER', CUSTOMERS[i % 3].actorUserId],
    { reason: 'Suspicious activity reported by customer' },
  ],
  (i) => [ADMIN, 'USER_UNBLOCKED', ['USER', CUSTOMERS[i % 3].actorUserId], { reason: null }],
  (i) => [
    SYSTEM,
    'USER_LOCKED',
    ['USER', CUSTOMERS[i % 3].actorUserId],
    { failedAttempts: 5, lockedMinutes: 15 },
  ],
  (i) => [
    SYSTEM,
    'INTEREST_ACCRUAL_RUN',
    ['JOB', mockUuid(700 + i)],
    { date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, accounts: 3, total: '1.27' },
  ],
  (i) => [
    CUSTOMERS[i % 3],
    'ACCOUNT_OPENED',
    ['ACCOUNT', mockUuid(400 + i)],
    { productCode: 'SAVINGS_STANDARD' },
  ],
  () => [SYSTEM, 'USER_REGISTERED', ['USER', mockUuid(600)], { customerNumber: '10000014' }],
];

function seed(): AuditEventDto[] {
  const now = Date.now();
  const list = Array.from({ length: 50 }, (_, i) => {
    // Every ~9 hours back.
    const at = new Date(now - (i * 9 + 1) * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const [actor, action, target, details] = KINDS[i % KINDS.length](i);
    return event(at, actor, action, target, details);
  });
  list.push(
    event('2026-11-01T08:00:00Z', SYSTEM, 'ADMIN_BOOTSTRAPPED', ['USER', 'mock-admin'], {
      email: 'admin@triobank.local',
    }),
  );
  return list;
}

// GET /admin/audit-events. Action and target id match exactly, the email by a part of it.
export const auditEvents: MockHandler = (req) => {
  const p = req.params;
  const from = p.get('from');
  const to = p.get('to');
  const actions = p.getAll('action') ?? [];
  const email = p.get('actorEmail')?.toLowerCase();
  const targetId = p.get('targetId')?.toLowerCase();
  const page = Math.max(Number(p.get('page') ?? 0), 0);
  const size = Math.min(Math.max(Number(p.get('size') ?? 20), 1), 100);

  const found = events.filter((e) => {
    const day = localDay(e.occurredAt);
    return (
      (!from || day >= from) &&
      (!to || day <= to) &&
      (!actions.length || actions.includes(e.action)) &&
      (!email || (e.actorEmail ?? '').toLowerCase().includes(email)) &&
      (!targetId || e.targetId === targetId)
    );
  });
  const body: PageResponse<AuditEventDto> = {
    content: found.slice(page * size, (page + 1) * size),
    page,
    size,
    totalElements: found.length,
    totalPages: Math.ceil(found.length / size),
  };
  return ok(req, body);
};

// Last: seed() needs KINDS above.
resetAuditMocks();
