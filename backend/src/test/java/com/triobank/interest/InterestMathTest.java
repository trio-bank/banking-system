package com.triobank.interest;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

class InterestMathTest {

    @Test
    void TC50_oneDayOnTenThousandAtFourPercent() {
        assertThat(InterestMath.daily(new BigDecimal("10000.00"), new BigDecimal("4.0000")))
                .isEqualTo(new BigDecimal("1.095890"));
    }

    @Test
    void keepsSixDecimalPlacesEvenForTinyAmounts() {
        assertThat(InterestMath.daily(new BigDecimal("0.01"), new BigDecimal("4.0000")))
                .isEqualTo(new BigDecimal("0.000001"));
        assertThat(InterestMath.daily(new BigDecimal("500.00"), BigDecimal.ZERO))
                .isEqualTo(new BigDecimal("0.000000"));
    }

    @Test
    void roundsHalfToEven() {
        // 3.65 × 0.005 / 36500 = 0.0000005 and 3.65 × 0.015 / 36500 = 0.0000015
        assertThat(InterestMath.daily(new BigDecimal("3.65"), new BigDecimal("0.0050")))
                .isEqualTo(new BigDecimal("0.000000"));
        assertThat(InterestMath.daily(new BigDecimal("3.65"), new BigDecimal("0.0150")))
                .isEqualTo(new BigDecimal("0.000002"));
    }

    @Test
    void TC52_grossAndTaxAfterThirtyOneDays() {
        BigDecimal gross = InterestMath.gross(new BigDecimal("33.972590"));

        assertThat(gross).isEqualTo(new BigDecimal("33.97"));
        assertThat(InterestMath.tax(gross)).isEqualTo(new BigDecimal("6.45"));
        assertThat(gross.subtract(InterestMath.tax(gross))).isEqualTo(new BigDecimal("27.52"));
    }

    @Test
    void lessThanHalfAGroszPaysNothing() {
        assertThat(InterestMath.gross(new BigDecimal("0.004999"))).isEqualTo(new BigDecimal("0.00"));
        assertThat(InterestMath.gross(new BigDecimal("0.005000"))).isEqualTo(new BigDecimal("0.00"));
        assertThat(InterestMath.gross(new BigDecimal("0.015000"))).isEqualTo(new BigDecimal("0.02"));
    }

    @Test
    void taxOnOneGroszRoundsToZero() {
        assertThat(InterestMath.tax(new BigDecimal("0.01"))).isEqualTo(new BigDecimal("0.00"));
        assertThat(InterestMath.tax(new BigDecimal("0.03"))).isEqualTo(new BigDecimal("0.01"));
    }

}
