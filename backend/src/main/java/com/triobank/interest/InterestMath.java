package com.triobank.interest;

import com.triobank.common.money.MoneyConstants;
import java.math.BigDecimal;

/**
 * Interest arithmetic, kept apart from the jobs so it can be tested on its own.
 */
final class InterestMath {

    private static final BigDecimal DAYS_TIMES_PERCENT = new BigDecimal("36500");

    private InterestMath() {
    }

    /**
     * Interest for one day: balance × yearly rate in percent / 100 / 365. Both divisions are done
     * at once, so the result is rounded only one time, to 6 decimal places.
     */
    static BigDecimal daily(BigDecimal balance, BigDecimal yearlyRatePercent) {
        return balance.multiply(yearlyRatePercent)
                .divide(DAYS_TIMES_PERCENT, MoneyConstants.ACCRUAL_SCALE, MoneyConstants.ROUNDING);
    }

}
