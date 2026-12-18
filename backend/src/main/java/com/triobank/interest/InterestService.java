package com.triobank.interest;

import com.triobank.account.AccountService;
import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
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
        return run(InterestJob.INTEREST_ACCRUAL, AuditAction.INTEREST_ACCRUAL_RUN, "day", day.toString(),
                accountService.listIdsForAccrual(), id -> step.accrue(id, day));
    }

    /**
     * Pays out the interest accrued on every active savings account and withholds 19% tax,
     * with the month in the transaction titles. Running it again for the same month posts nothing,
     * because the accrued interest is already back at zero.
     */
    public JobRunResult capitalize(YearMonth month) {
        return run(InterestJob.INTEREST_CAPITALIZATION, AuditAction.INTEREST_CAPITALIZATION_RUN, "month",
                month.toString(), accountService.listIdsForCapitalization(), id -> step.capitalize(id, month));
    }

    private JobRunResult run(InterestJob job, AuditAction action, String parameterName, String parameter,
                             List<UUID> accountIds, Function<UUID, AccountOutcome> perAccount) {
        Instant startedAt = Instant.now(clock);
        int processed = 0;
        int skipped = 0;
        int failed = 0;
        int transactions = 0;
        for (UUID accountId : accountIds) {
            try {
                AccountOutcome outcome = perAccount.apply(accountId);
                if (outcome.skipped()) {
                    skipped++;
                } else {
                    processed++;
                    transactions += outcome.transactionsCreated();
                }
            } catch (RuntimeException e) {
                failed++;
                log.warn("{} for account {} ({}) failed", job, accountId, parameter, e);
            }
        }
        Instant finishedAt = Instant.now(clock);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put(parameterName, parameter);
        details.put("processedAccounts", processed);
        details.put("skippedAccounts", skipped);
        details.put("failedAccounts", failed);
        if (job == InterestJob.INTEREST_CAPITALIZATION) {
            details.put("transactionsCreated", transactions);
        }
        auditService.record(AuditEventCommand.builder()
                .action(action)
                .actorRole("SYSTEM")
                .targetType("JOB")
                .details(details)
                .build());
        log.info("{} for {}: {} accounts processed, {} skipped, {} failed, {} transactions",
                job, parameter, processed, skipped, failed, transactions);
        return new JobRunResult(job, parameter, processed, skipped, failed, transactions, startedAt, finishedAt);
    }

}
