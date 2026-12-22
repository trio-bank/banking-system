package com.triobank.interest;

import com.triobank.account.Account;
import com.triobank.account.AccountService;
import com.triobank.account.SystemAccountCode;
import com.triobank.ledger.LedgerService;
import com.triobank.ledger.PostingCommand;
import com.triobank.ledger.transaction.Channel;
import com.triobank.ledger.transaction.DefaultTitles;
import com.triobank.ledger.transaction.TransactionType;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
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
    private final LedgerService ledgerService;

    InterestAccountStep(AccountService accountService, LedgerService ledgerService) {
        this.accountService = accountService;
        this.ledgerService = ledgerService;
    }

    /**
     * Adds one day of interest to a savings account. Everything is checked again under the lock,
     * because the account may have changed since the job listed it.
     */
    @Transactional
    public AccountOutcome accrue(UUID accountId, LocalDate day) {
        Account account = accountService.getForAccrual(accountId);
        if (!account.isActive() || account.getBalance().signum() <= 0 || alreadyAccrued(account, day)) {
            return AccountOutcome.SKIPPED;
        }
        BigDecimal interest = InterestMath.daily(account.getBalance(), account.getProduct().getInterestRate());
        account.accrueInterest(interest, day);
        return AccountOutcome.processed(0);
    }

    /**
     * Pays out the interest accrued on a savings account and withholds the tax from it.
     * A blocked account keeps its interest until a run after it is unblocked.
     */
    @Transactional
    public AccountOutcome capitalize(UUID accountId, YearMonth month) {
        Account account = accountService.getForAccrual(accountId);
        if (!account.isActive() || account.getAccruedInterest().signum() <= 0) {
            return AccountOutcome.SKIPPED;
        }
        BigDecimal gross = InterestMath.gross(account.getAccruedInterest());
        BigDecimal tax = InterestMath.tax(gross);
        String customerName = account.getCustomer().getFullName();
        int transactions = 0;
        if (gross.signum() > 0) {
            ledgerService.post(PostingCommand.builder()
                    .type(TransactionType.INTEREST)
                    .channel(Channel.SYSTEM)
                    .sourceAccountId(accountService.getSystemAccountId(SystemAccountCode.BANK_INTEREST_EXPENSE))
                    .targetAccountId(accountId)
                    .amount(gross)
                    .currency(account.getCurrency())
                    .title(DefaultTitles.interestCapitalization(month))
                    .senderName(DefaultTitles.BANK_NAME)
                    .recipientName(customerName)
                    .build());
            transactions++;
        }
        if (tax.signum() > 0) {
            ledgerService.post(PostingCommand.builder()
                    .type(TransactionType.TAX)
                    .channel(Channel.SYSTEM)
                    .sourceAccountId(accountId)
                    .targetAccountId(accountService.getSystemAccountId(SystemAccountCode.BANK_TAX_LIABILITY))
                    .amount(tax)
                    .currency(account.getCurrency())
                    .title(DefaultTitles.interestTax(month))
                    .senderName(customerName)
                    .recipientName(DefaultTitles.BANK_NAME)
                    .build());
            transactions++;
        }
        // the postings refreshed this same object, so the reset is not lost
        account.resetAccruedInterest();
        return AccountOutcome.processed(transactions);
    }

    private static boolean alreadyAccrued(Account account, LocalDate day) {
        LocalDate last = account.getLastAccrualDate();
        return last != null && !last.isBefore(day);
    }

}
