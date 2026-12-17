package com.triobank.interest;

import java.time.Instant;

/**
 * Summary of one run of an interest job.
 *
 * @param parameter           the day ({@code 2026-12-16}) or the month ({@code 2026-12}) the job ran for
 * @param processedAccounts   accounts the job changed
 * @param skippedAccounts     accounts it looked at and left alone (already done, not active, no money)
 * @param failedAccounts      accounts where something went wrong; they are logged and the run goes on
 * @param transactionsCreated ledger transactions posted; always 0 for accrual
 */
public record JobRunResult(
        InterestJob job,
        String parameter,
        int processedAccounts,
        int skippedAccounts,
        int failedAccounts,
        int transactionsCreated,
        Instant startedAt,
        Instant finishedAt) {
}
