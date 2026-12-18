package com.triobank.interest;

import com.triobank.common.config.BankProperties;
import java.time.Clock;
import java.time.YearMonth;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * On the first day of every month, after the accrual for the last day has run, pays out
 * the interest of the month before. Scheduling is off in tests; there the service is called directly.
 */
@Component
public class InterestCapitalizationJob {

    private final InterestService interestService;
    private final BankProperties bankProperties;
    private final Clock clock;

    public InterestCapitalizationJob(InterestService interestService, BankProperties bankProperties, Clock clock) {
        this.interestService = interestService;
        this.bankProperties = bankProperties;
        this.clock = clock;
    }

    @Scheduled(cron = "0 30 0 1 * *", zone = "${bank.time-zone}")
    public void run() {
        interestService.capitalize(previousMonth());
    }

    /** The month before the current one in the bank's time zone. */
    YearMonth previousMonth() {
        return YearMonth.now(clock.withZone(bankProperties.timeZone())).minusMonths(1);
    }

}
