package com.triobank.interest;

import com.triobank.account.Account;
import com.triobank.account.AccountService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The work of the interest jobs on a single account. It is a separate bean so that every account
 * gets its own transaction: a call from {@link InterestService} goes through the Spring proxy,
 * and one account failing does not roll back the others.
 */
@Service
class InterestAccountStep {

    private final AccountService accountService;

    InterestAccountStep(AccountService accountService) {
        this.accountService = accountService;
    }

    /**
     * Adds one day of interest to a savings account. Everything is checked again under the lock,
     * because the account may have changed since the job listed it.
     */
    @Transactional
    public AccrualOutcome accrue(UUID accountId, LocalDate day) {
        Account account = accountService.getForAccrual(accountId);
        if (!account.isActive() || account.getBalance().signum() <= 0 || alreadyAccrued(account, day)) {
            return AccrualOutcome.SKIPPED;
        }
        BigDecimal interest = InterestMath.daily(account.getBalance(), account.getProduct().getInterestRate());
        account.accrueInterest(interest, day);
        return AccrualOutcome.ACCRUED;
    }

    private static boolean alreadyAccrued(Account account, LocalDate day) {
        LocalDate last = account.getLastAccrualDate();
        return last != null && !last.isBefore(day);
    }

}
