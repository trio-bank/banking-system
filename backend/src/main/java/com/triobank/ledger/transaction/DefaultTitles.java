package com.triobank.ledger.transaction;

import java.time.YearMonth;

/**
 * Titles and names the backend fills in when the client leaves them out.
 */
public final class DefaultTitles {

    /** Shown as the other party when money comes from or goes to one of the bank's own accounts. */
    public static final String BANK_NAME = "Trio Bank";

    public static final String OWN_TRANSFER = "Own transfer";
    public static final String INTERNAL_TRANSFER = "Funds transfer";
    public static final String ATM_DEPOSIT = "ATM cash deposit";
    public static final String ATM_WITHDRAWAL = "ATM cash withdrawal";
    public static final String BRANCH_DEPOSIT = "Branch cash deposit";
    public static final String BRANCH_WITHDRAWAL = "Branch cash withdrawal";

    private DefaultTitles() {
    }

    /** E.g. "Interest capitalization 2026-11". */
    public static String interestCapitalization(YearMonth month) {
        return "Interest capitalization " + month;
    }

    /** E.g. "Interest tax 19% 2026-11". */
    public static String interestTax(YearMonth month) {
        return "Interest tax 19% " + month;
    }

}
