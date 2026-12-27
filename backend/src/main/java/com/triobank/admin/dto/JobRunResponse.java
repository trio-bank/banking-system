package com.triobank.admin.dto;

import com.triobank.interest.InterestJob;
import com.triobank.interest.JobRunResult;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;

/**
 * Summary of an interest job run by an admin. Accounts that failed are not listed here,
 * they are in the audit log and the application log.
 */
public record JobRunResponse(
        InterestJob job,
        @Schema(example = "2026-10-23", description = "The day or the month the job ran for") String parameter,
        int processedAccounts,
        @Schema(description = "Already done, not active, or nothing to accrue or pay out") int skippedAccounts,
        @Schema(description = "Always 0 for accrual") int transactionsCreated,
        Instant startedAt,
        Instant finishedAt) {

    public static JobRunResponse from(JobRunResult result) {
        return new JobRunResponse(result.job(), result.parameter(), result.processedAccounts(),
                result.skippedAccounts(), result.transactionsCreated(), result.startedAt(), result.finishedAt());
    }

}
