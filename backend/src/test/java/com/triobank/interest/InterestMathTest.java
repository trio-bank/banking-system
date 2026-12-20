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

}
