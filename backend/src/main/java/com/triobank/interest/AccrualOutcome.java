package com.triobank.interest;

/** What the accrual did with one account. */
enum AccrualOutcome {

    /** Interest for the day was added. */
    ACCRUED,
    /** Nothing changed: the day was already counted, the account is not active or holds no money. */
    SKIPPED

}
