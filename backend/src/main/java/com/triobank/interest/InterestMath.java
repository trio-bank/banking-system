package com.triobank.interest;

import com.triobank.common.money.MoneyConstants;
import java.math.BigDecimal;

/**
 * Interest arithmetic, kept apart from the jobs so it can be tested on its own.
 */
final class InterestMath {

    private static final BigDecimal DAYS_TIMES_PERCENT = new BigDecimal("36500");
    private static final BigDecimal TAX_RATE = new BigDecimal("0.19");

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

    /** Interest to pay out: the accrued amount rounded to whole grosze. The rest is dropped. */
    static BigDecimal gross(BigDecimal accrued) {
        return accrued.setScale(MoneyConstants.SCALE, MoneyConstants.ROUNDING);
    }

    /** The 19% tax withheld from the paid out interest, rounded to whole grosze. */
    static BigDecimal tax(BigDecimal gross) {
        return gross.multiply(TAX_RATE).setScale(MoneyConstants.SCALE, MoneyConstants.ROUNDING);
    }

}
