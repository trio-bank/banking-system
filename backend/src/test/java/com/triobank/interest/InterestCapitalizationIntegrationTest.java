package com.triobank.interest;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.body;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Monthly interest capitalization against a real database. Ledger invariants are checked after
 * every test by {@link ApiTestBase}. Other tests share the database, so the checks look at
 * the accounts created here.
 */
class InterestCapitalizationIntegrationTest extends ApiTestBase {

    private static final YearMonth MONTH = YearMonth.of(2026, 11);

    @Autowired
    private InterestService interestService;

    @Test
    void TC52_paysOutInterestAndWithholdsTax() throws Exception {
        Savings savings = savingsWith("1000.00");
        setAccrued(savings.id(), "33.972590");
        BigDecimal expenseBefore = systemBalance("BANK_INTEREST_EXPENSE");
        BigDecimal taxBefore = systemBalance("BANK_TAX_LIABILITY");

        JobRunResult result = interestService.capitalize(MONTH);

        assertThat(api.balance(savings.token(), savings.id())).isEqualByComparingTo("1027.52");
        assertThat(accrued(savings.id())).isEqualByComparingTo("0");
        assertThat(systemBalance("BANK_INTEREST_EXPENSE")).isEqualByComparingTo(expenseBefore.subtract(
                new BigDecimal("33.97")));
        assertThat(systemBalance("BANK_TAX_LIABILITY")).isEqualByComparingTo(taxBefore.add(new BigDecimal("6.45")));
        assertThat(result.transactionsCreated()).isGreaterThanOrEqualTo(2);
        assertThat(result.failedAccounts()).isZero();

        String history = body(api.history(savings.token(), savings.id(), 0, 20).andExpect(status().isOk()));
        assertHistoryItem(history, "INTEREST", "INCOMING", "33.97", "Interest capitalization 2026-11");
        assertHistoryItem(history, "TAX", "OUTGOING", "6.45", "Interest tax 19% 2026-11");
    }

    @Test
    void secondRunForTheSameMonthPostsNothing() throws Exception {
        Savings savings = savingsWith("1000.00");
        setAccrued(savings.id(), "33.972590");
        interestService.capitalize(MONTH);
        long transactions = transactionsOf(savings.id());

        interestService.capitalize(MONTH);

        assertThat(transactionsOf(savings.id())).isEqualTo(transactions);
        assertThat(api.balance(savings.token(), savings.id())).isEqualByComparingTo("1027.52");
    }

    @Test
    void blockedAccountKeepsItsInterestForLater() throws Exception {
        Savings savings = savingsWith("1000.00");
        setAccrued(savings.id(), "12.345678");
        setAccountStatus(savings.id(), "BLOCKED");
        long transactions = transactionsOf(savings.id());

        interestService.capitalize(MONTH);

        assertThat(accrued(savings.id())).isEqualByComparingTo("12.345678");
        assertThat(transactionsOf(savings.id())).isEqualTo(transactions);

        setAccountStatus(savings.id(), "ACTIVE");
        interestService.capitalize(MONTH.plusMonths(1));

        assertThat(accrued(savings.id())).isEqualByComparingTo("0");
        assertThat(api.balance(savings.token(), savings.id())).isEqualByComparingTo("1010.00"); // 12.35 - 2.35
    }

    @Test
    void remainderBelowHalfAGroszIsDroppedWithoutPostings() throws Exception {
        Savings savings = savingsWith("1000.00");
        setAccrued(savings.id(), "0.004000");
        long transactions = transactionsOf(savings.id());

        interestService.capitalize(MONTH);

        assertThat(accrued(savings.id())).isEqualByComparingTo("0");
        assertThat(transactionsOf(savings.id())).isEqualTo(transactions);
        assertThat(api.balance(savings.token(), savings.id())).isEqualByComparingTo("1000.00");
    }

    @Test
    void everyRunIsAudited() {
        long before = countRows("SELECT count(*) FROM audit_events WHERE action = 'INTEREST_CAPITALIZATION_RUN' "
                + "AND actor_role = 'SYSTEM' AND details ->> 'month' = ?", MONTH.toString());

        interestService.capitalize(MONTH);

        assertThat(countRows("SELECT count(*) FROM audit_events WHERE action = 'INTEREST_CAPITALIZATION_RUN' "
                + "AND actor_role = 'SYSTEM' AND details ->> 'month' = ?", MONTH.toString())).isEqualTo(before + 1);
    }

    private record Savings(UUID id, String token) {
    }

    /** A new customer's savings account with the given amount moved to it from their personal account. */
    private Savings savingsWith(String amount) throws Exception {
        Customer customer = api.newCustomerWithBalance(amount);
        UUID savingsId = api.openAccountId(customer.token(), SAVINGS, "Savings");
        String savingsIban = jdbc.queryForObject("SELECT iban FROM accounts WHERE id = ?", String.class, savingsId);
        api.transfer(customer.token(), customer.personalAccountId(), savingsIban, null, null, amount, newKey())
                .andExpect(status().isCreated());
        return new Savings(savingsId, customer.token());
    }

    private void setAccrued(UUID accountId, String accrued) {
        jdbc.update("UPDATE accounts SET accrued_interest = ? WHERE id = ?", new BigDecimal(accrued), accountId);
    }

    private BigDecimal accrued(UUID accountId) {
        return jdbc.queryForObject("SELECT accrued_interest FROM accounts WHERE id = ?", BigDecimal.class, accountId);
    }

    private BigDecimal systemBalance(String code) {
        return jdbc.queryForObject("SELECT balance FROM accounts WHERE system_code = ?", BigDecimal.class, code);
    }

    private long transactionsOf(UUID accountId) {
        return countRows("SELECT count(*) FROM transactions WHERE source_account_id = ? OR target_account_id = ?",
                accountId, accountId);
    }

    private static void assertHistoryItem(String history, String type, String direction, String amount,
                                          String title) {
        List<Map<String, Object>> items = JsonPath.read(history, "$.content[?(@.type == '" + type + "')]");
        assertThat(items).hasSize(1);
        assertThat(items.get(0))
                .containsEntry("direction", direction)
                .containsEntry("amount", amount)
                .containsEntry("title", title)
                .containsEntry("counterpartyName", "Trio Bank")
                .containsEntry("channel", "SYSTEM");
    }

}
