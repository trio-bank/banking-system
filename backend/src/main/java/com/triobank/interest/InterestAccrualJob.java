package com.triobank.interest;

import com.triobank.common.config.BankProperties;
import java.time.Clock;
import java.time.LocalDate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Every night shortly after midnight in Warsaw, adds interest for the day that just ended.
 * Scheduling is off in tests; there the service is called directly.
 */
@Component
public class InterestAccrualJob {

    private final InterestService interestService;
    private final BankProperties bankProperties;
    private final Clock clock;

    public InterestAccrualJob(InterestService interestService, BankProperties bankProperties, Clock clock) {
        this.interestService = interestService;
        this.bankProperties = bankProperties;
        this.clock = clock;
    }

    @Scheduled(cron = "0 5 0 * * *", zone = "${bank.time-zone}")
    public void run() {
        interestService.accrue(yesterday());
    }

    /** The day before today in the bank's time zone. */
    LocalDate yesterday() {
        return LocalDate.now(clock.withZone(bankProperties.timeZone())).minusDays(1);
    }

}
