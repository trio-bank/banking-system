package com.triobank.interest;

/**
 * What an interest job did with one account.
 *
 * @param skipped             nothing changed: the day was already counted, the account is not active,
 *                            or there was nothing to accrue or pay out
 * @param transactionsCreated ledger transactions posted: 0 for accrual, 0 to 2 for capitalization
 */
record AccountOutcome(boolean skipped, int transactionsCreated) {

    static final AccountOutcome SKIPPED = new AccountOutcome(true, 0);

    static AccountOutcome processed(int transactionsCreated) {
        return new AccountOutcome(false, transactionsCreated);
    }

}
