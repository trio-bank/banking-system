package com.triobank.interest;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Daily interest accrual against a real database. Other tests share the database, so the checks
 * look at the accounts created here, not at the totals of a run.
 */
class InterestAccrualIntegrationTest extends ApiTestBase {

    private static final LocalDate DAY = LocalDate.of(2026, 12, 16);

    @Autowired
    private InterestService interestService;

    @Test
    void TC51_secondRunForTheSameDaySkipsTheAccount() throws Exception {
        UUID savingsId = savingsWith("10000.00");

        interestService.accrue(DAY);
        assertAccrual(savingsId, "1.095890", DAY);

        JobRunResult again = interestService.accrue(DAY);
        assertAccrual(savingsId, "1.095890", DAY);
        assertThat(again.skippedAccounts()).isPositive();

        interestService.accrue(DAY.minusDays(1));
        assertAccrual(savingsId, "1.095890", DAY);

        interestService.accrue(DAY.plusDays(1));
        assertAccrual(savingsId, "2.191780", DAY.plusDays(1));
    }

    @Test
    void TC53_blockedSavingsAccountEarnsNothing() throws Exception {
        UUID savingsId = savingsWith("10000.00");
        setAccountStatus(savingsId, "BLOCKED");

        interestService.accrue(DAY);

        assertAccrual(savingsId, "0.000000", null);
    }

    @Test
    void emptySavingsAndPersonalAccountsEarnNothing() throws Exception {
        Customer customer = api.newCustomerWithBalance("5000.00");
        UUID emptySavingsId = api.openAccountId(customer.token(), SAVINGS, "Empty savings");

        interestService.accrue(DAY);

        assertAccrual(emptySavingsId, "0.000000", null);
        assertAccrual(customer.personalAccountId(), "0.000000", null);
    }

    @Test
    void everyRunIsAudited() {
        long before = accrualRunsFor(DAY);

        JobRunResult result = interestService.accrue(DAY);

        assertThat(accrualRunsFor(DAY)).isEqualTo(before + 1);
        assertThat(result.job()).isEqualTo(InterestJob.INTEREST_ACCRUAL);
        assertThat(result.parameter()).isEqualTo("2026-12-16");
        assertThat(result.failedAccounts()).isZero();
        assertThat(result.transactionsCreated()).isZero();
    }

    /** A new customer's savings account with the given amount moved to it from their personal account. */
    private UUID savingsWith(String amount) throws Exception {
        Customer customer = api.newCustomerWithBalance(amount);
        UUID savingsId = api.openAccountId(customer.token(), SAVINGS, "Savings");
        String savingsIban = jdbc.queryForObject("SELECT iban FROM accounts WHERE id = ?", String.class, savingsId);
        api.transfer(customer.token(), customer.personalAccountId(), savingsIban, null, null, amount, newKey())
                .andExpect(status().isCreated());
        return savingsId;
    }

    private void assertAccrual(UUID accountId, String accrued, LocalDate lastDay) {
        BigDecimal actual = jdbc.queryForObject("SELECT accrued_interest FROM accounts WHERE id = ?",
                BigDecimal.class, accountId);
        Date last = jdbc.queryForObject("SELECT last_accrual_date FROM accounts WHERE id = ?", Date.class, accountId);
        assertThat(actual).isEqualByComparingTo(accrued);
        assertThat(last == null ? null : last.toLocalDate()).isEqualTo(lastDay);
    }

    private long accrualRunsFor(LocalDate day) {
        return countRows("SELECT count(*) FROM audit_events WHERE action = 'INTEREST_ACCRUAL_RUN' "
                + "AND actor_role = 'SYSTEM' AND target_type = 'JOB' AND details ->> 'day' = ?", day.toString());
    }

}
