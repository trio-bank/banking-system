package com.triobank.interest;

import com.triobank.account.AccountService;
import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Runs the interest jobs. Used both by the scheduler and by the admin demo endpoints.
 * The methods here have no transaction of their own: each account is handled in its own one.
 */
@Service
public class InterestService {

    private static final Logger log = LoggerFactory.getLogger(InterestService.class);

    private final AccountService accountService;
    private final InterestAccountStep step;
    private final AuditService auditService;
    private final Clock clock;

    public InterestService(AccountService accountService, InterestAccountStep step, AuditService auditService,
                           Clock clock) {
        this.accountService = accountService;
        this.step = step;
        this.auditService = auditService;
        this.clock = clock;
    }

    /**
     * Adds interest for the given day to every active savings account with money on it.
     * Running it again for the same day changes nothing.
     */
    public JobRunResult accrue(LocalDate day) {
        Instant startedAt = Instant.now(clock);
        int processed = 0;
        int skipped = 0;
        int failed = 0;
        for (UUID accountId : accountService.listIdsForAccrual()) {
            try {
                if (step.accrue(accountId, day) == AccrualOutcome.ACCRUED) {
                    processed++;
                } else {
                    skipped++;
                }
            } catch (RuntimeException e) {
                failed++;
                log.warn("Interest accrual for account {} on {} failed", accountId, day, e);
            }
        }
        Instant finishedAt = Instant.now(clock);

        auditService.record(AuditEventCommand.builder()
                .action(AuditAction.INTEREST_ACCRUAL_RUN)
                .actorRole("SYSTEM")
                .targetType("JOB")
                .details(Map.of(
                        "day", day.toString(),
                        "processedAccounts", processed,
                        "skippedAccounts", skipped,
                        "failedAccounts", failed))
                .build());
        log.info("Interest accrual for {}: {} accounts processed, {} skipped, {} failed",
                day, processed, skipped, failed);
        return new JobRunResult(InterestJob.INTEREST_ACCRUAL, day.toString(), processed, skipped, failed, 0,
                startedAt, finishedAt);
    }

}
