package com.triobank.payment;

import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.Parallel;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/**
 * TC-30 through the HTTP API (docs/09-testing.md §4.2). The same rules are checked at the LedgerService level
 * in LedgerConcurrencyIntegrationTest; here the whole path runs: controller, idempotency, TransferService, ledger.
 * The ledger invariants (TC-38) are checked after the class by LedgerInvariantExtension.
 * <p>
 * If you see "Connection is not available, request timed out", raise
 * {@code spring.datasource.hikari.maximum-pool-size} in application-test.yml (the default pool has 10 connections).
 */
class TransferConcurrencyIntegrationTest extends ApiTestBase {

    private static final String RECIPIENT_NAME = "Jan Kowalski";

    private record Outcome(int status, String code) {
    }

    @Test
    @Tag("TC-30")
    void TC30_fiftyParallelTransfers_exactlyTenSucceedAndBalanceNeverGoesNegative() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        Customer b = api.newCustomer();

        List<Callable<Outcome>> tasks = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            tasks.add(() -> send(a, b, "10.00"));
        }
        List<Outcome> outcomes = Parallel.run(tasks, 50);

        assertThat(outcomes).as(outcomes.toString()).filteredOn(o -> o.status() == 201).hasSize(10);
        assertThat(outcomes).filteredOn(o -> o.status() != 201).hasSize(40).allSatisfy(o -> {
            assertThat(o.status()).isEqualTo(422);
            assertThat(o.code()).isEqualTo("INSUFFICIENT_FUNDS");
        });
        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("0.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("100.00");
    }

    @Test
    @Tag("TC-30")
    void TC30_oppositeTransfersAtoBandBtoA_doNotDeadlock() throws Exception {
        Customer a = api.newCustomerWithBalance("1000.00");
        Customer b = api.newCustomerWithBalance("1000.00");

        List<Callable<Outcome>> tasks = new ArrayList<>();
        for (int i = 0; i < 100; i++) {
            tasks.add(() -> send(a, b, "1.00"));
            tasks.add(() -> send(b, a, "1.00"));
        }
        List<Outcome> outcomes = Parallel.run(tasks, 20);

        assertThat(outcomes).as("all 200 transfers are completed").hasSize(200)
                .allSatisfy(o -> assertThat(o.status()).as("code " + o.code()).isEqualTo(201));
        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("1000.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("1000.00");
        // each customer made one deposit and 100 transfers
        assertThat(countTransactionsOfUser(a.userId())).isEqualTo(101);
        assertThat(countTransactionsOfUser(b.userId())).isEqualTo(101);
    }

    /** Every call has its own Idempotency-Key, so each one is a different transfer. */
    private Outcome send(Customer from, Customer to, String amount) throws Exception {
        MvcResult result = api.transfer(from.token(), from.personalAccountId(), to.iban(), RECIPIENT_NAME, null,
                amount, newKey()).andReturn();
        int status = result.getResponse().getStatus();
        String code = null;
        if (status != 201) {
            try {
                code = JsonPath.read(result.getResponse().getContentAsString(), "$.code");
            } catch (RuntimeException ex) {
                code = "NO_ERROR_CODE_IN_BODY";
            }
        }
        return new Outcome(status, code);
    }

}
