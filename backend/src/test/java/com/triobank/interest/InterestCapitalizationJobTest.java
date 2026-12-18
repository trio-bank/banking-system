package com.triobank.interest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.triobank.common.config.BankProperties;
import java.time.Clock;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class InterestCapitalizationJobTest {

    private static final BankProperties BANK = new BankProperties("99900012", "PLN", ZoneId.of("Europe/Warsaw"));

    private final InterestService interestService = mock(InterestService.class);

    @Test
    void onTheFirstInWarsawCapitalizesTheMonthBefore() {
        // 23:30 UTC on 30 November is already 00:30 on 1 December in Warsaw
        InterestCapitalizationJob job = jobAt("2026-11-30T23:30:00Z");

        job.run();

        verify(interestService).capitalize(YearMonth.of(2026, 11));
    }

    @Test
    void januaryCapitalizesDecemberOfTheYearBefore() {
        assertThat(jobAt("2026-12-31T23:30:00Z").previousMonth()).isEqualTo(YearMonth.of(2026, 12));
    }

    private InterestCapitalizationJob jobAt(String instant) {
        Clock clock = Clock.fixed(Instant.parse(instant), ZoneOffset.UTC);
        return new InterestCapitalizationJob(interestService, BANK, clock);
    }

}
