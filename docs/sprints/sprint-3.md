# Sprint 3 Report (Release v0.3.0)

| | |
|---|---|
| **Sprint** | Sprint 3 — Transfers |
| **Release** | `v0.3.0` (#246) |
| **Period** | 2026-11-23 – 2026-12-06 |
| **Team** | Marko Zhenchuk, Hryhorii Martynkian, Kateryna Valentyuk |
| **Status** | Completed |

---

## 1. Summary & Metrics

- **Delivered Epics & Stories:** 4 Epics (`E5`, `E6`, `E4`, `E10`), 4 User Stories (`US-10`–`US-13`)
- **Issues Completed:** 30 / 32 closed (94%; remaining `#246` is the release merge/tag task itself under `#192`)
- **Backend Test Coverage:** TODO: XX% instructions / XX% branches (JaCoCo; 592 backend tests passing)
- **QA / Test Cases Covered:** `TC-20`–`TC-33`, `TC-40`–`TC-43` + E2E journeys 2 (completed), 3 & 4

---

## 2. Completed Scope

### E5 — Transfers (#189)
- **US-10 Own transfer (#193):**
  - `#199` `T1 POST /transfers`: own transfers (`BE`)
  - `#210` Transfer page: own transfer (`FE`)
  - `#211` Transfer confirmation and result (`FE`)
  - `#236` Integration tests for own transfers (`personal ↔ savings`, same account rejection) (`TC-20`–`TC-22`) (`QA`)
- **US-11 Internal transfer (#194):**
  - `#200` `T1 POST /transfers`: transfers to another customer (`BE`)
  - `#212` Transfer to another customer: recipient, IBAN, and error handling (`FE`)
  - `#237` Integration tests for transfer to client, insufficient funds, and savings transfer policy (`TC-23`–`TC-25`) (`QA`)
  - `#238` Integration tests for recipient IBAN validation, blocked account, and field errors (`TC-26`–`TC-29`) (`QA`)
- **US-13 Transaction details (#195):**
  - `#201` `T2 GET /transactions/{transactionId}` (`BE`)
  - `#213` Transaction details page (`FE`)
  - `#239` Integration tests for transaction details (`own → 200 / other → 404`) (`TC-33`) (`QA`)
- **Shared Frontend & Concurrency / Idempotency:**
  - `#209` Transfer and transaction models and API services for `T1`, `T2`, and `C5` filters (`FE`)
  - `#241` Concurrency `A↔B` (100 iterations) and transfer idempotency integration tests (`TC-30`, `TC-31`) (`QA`)

### E6 — ATM & Transaction History (#190)
- **US-12 History (filters) (#196):**
  - `#202` `C5` history filters: `from`, `to`, `direction`, `type` (`BE`)
  - `#203` Performance check of account history query (`BE`)
  - `#214` History filters UI: date range, direction, type (`FE`)
  - `#240` Integration tests for history filters and DB index verification (`TC-32`) (`QA`)

### E4 — Ledger Core (#191)
- Closed after verifying double-entry ledger invariants (`TC-38`) and bidirectional transfer concurrency/idempotency (`#241`, `TC-30`, `TC-31`).

### E10 — Quality & Release (#192)
- **QA (Security & E2E):**
  - `#242` Security suite: client data isolation and role verification (`TC-40`–`TC-43`)
  - `#243` E2E journey 2 (completion): `ATM deposit → open savings → own transfer → history`
  - `#247` E2E journey 3: transfer between two clients (`A → B`) and balance updates
  - `#248` E2E journey 4: failed transfer (`INSUFFICIENT_FUNDS`) and UI error display
- **DevOps & Documentation:**
  - `#244` Staging/demo deploy pipeline draft (`deploy.yml`, `docker-compose.demo.yml`, `deploy/Caddyfile`, `deploy/README.md`)
  - `#245` Sprint 2 report finalization (`docs/sprints/sprint-2.md`) and retrospective
- **Release:**
  - `#246` Release `v0.3.0`: `develop → main`, git tag, and release notes

---

## 3. Retrospective

### What Went Well
- **Transfer safety & concurrency verification:** Testing bidirectional transfers (`A↔B`), idempotency keys (`#241`), and cross-customer data isolation (`#242`) confirmed that locking and authorization rules hold under concurrent load.
- **Full user journey coverage:** Completing E2E journey 2 (`#243`) and adding multi-client and error-handling journeys (`#247`, `#248`) gave end-to-end verification across all transfer flows before tagging `v0.3.0`.
- **Early deployment readiness:** Preparing the VPS Docker Compose stack with Caddy reverse proxy (`#244`) ahead of Sprint 4 de-risked the upcoming first demo deployment.

### What Could Be Improved
- **Coordinating shared test files:** Splitting E2E tasks (`#243`, `#247`, `#248`) that modify the same test file (`ApiJourneyTest.java`) requires sequential merging to avoid merge conflicts.
- **Test data isolation across suites:** Ensuring unique generated identifiers (such as PESEL values in `TestDataFactory`) prevents cross-test collisions regardless of JUnit/Surefire execution order.