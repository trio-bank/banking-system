package com.triobank.interest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.triobank.common.config.BankProperties;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class InterestAccrualJobTest {

    private static final BankProperties BANK = new BankProperties("99900012", "PLN", ZoneId.of("Europe/Warsaw"));

    private final InterestService interestService = mock(InterestService.class);

    @Test
    void afterMidnightInWarsawAccruesForTheDayBefore() {
        // 23:10 UTC on the 16th is already 00:10 on the 17th in Warsaw
        InterestAccrualJob job = jobAt("2026-12-16T23:10:00Z");

        job.run();

        verify(interestService).accrue(LocalDate.of(2026, 12, 16));
    }

    @Test
    void beforeMidnightInWarsawTheDayBeforeIsStillTheUtcDayBefore() {
        // 22:50 UTC on the 16th is 23:50 on the 16th in Warsaw
        assertThat(jobAt("2026-12-16T22:50:00Z").yesterday()).isEqualTo(LocalDate.of(2026, 12, 15));
    }

    @Test
    void summerTimeIsTakenIntoAccount() {
        // 22:10 UTC on 30 June is 00:10 on 1 July in Warsaw (UTC+2)
        assertThat(jobAt("2026-06-30T22:10:00Z").yesterday()).isEqualTo(LocalDate.of(2026, 6, 30));
    }

    private InterestAccrualJob jobAt(String instant) {
        Clock clock = Clock.fixed(Instant.parse(instant), ZoneOffset.UTC);
        return new InterestAccrualJob(interestService, BANK, clock);
    }

}
