package com.triobank.payment;

import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.body;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import org.springframework.test.web.servlet.ResultActions;

/**
 * TC-31 at the HTTP level: the Idempotency-Key header on POST /transfers (BR-18, NFR-CON-02).
 * The service level (IdempotentExecutor) is covered in LedgerConcurrencyIntegrationTest.
 */
class TransferIdempotencyIntegrationTest extends ApiTestBase {

    private static final String RECIPIENT_NAME = "Jan Kowalski";

    private record Outcome(int status, String transactionId) {
    }

    @Test
    @Tag("TC-31")
    void TC31_replayWithSameKey_returnsTheOriginalTransactionWith200() throws Exception {
        Customer a = api.newCustomerWithBalance("500.00");
        Customer b = api.newCustomer();
        String key = newKey();

        String first = body(send(a, b, "100.00", key).andExpect(status().isCreated()));
        String replay = body(send(a, b, "100.00", key).andExpect(status().isOk()));

        Object firstJson = JsonPath.read(first, "$");
        Object replayJson = JsonPath.read(replay, "$");
        assertThat(replayJson).as("replay returns the same body").isEqualTo(firstJson);
        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("400.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("100.00");
        assertThat(countTransactionsOfUser(a.userId())).as("the deposit and one transfer").isEqualTo(2);
    }

    @Test
    @Tag("TC-31")
    void TC31_sameKeyWithDifferentAmount_isRejectedWith409() throws Exception {
        Customer a = api.newCustomerWithBalance("500.00");
        Customer b = api.newCustomer();
        String key = newKey();
        send(a, b, "100.00", key).andExpect(status().isCreated());

        assertProblem(send(a, b, "200.00", key), 409, "IDEMPOTENCY_KEY_REUSED");

        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("400.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("100.00");
    }

    @Test
    @Tag("TC-31")
    void TC31_sameKeyWithDifferentRecipient_isRejectedWith409() throws Exception {
        Customer a = api.newCustomerWithBalance("500.00");
        Customer b = api.newCustomer();
        Customer c = api.newCustomer();
        String key = newKey();
        send(a, b, "100.00", key).andExpect(status().isCreated());

        assertProblem(send(a, c, "100.00", key), 409, "IDEMPOTENCY_KEY_REUSED");

        assertThat(api.balance(c.token(), c.personalAccountId())).isEqualByComparingTo("0.00");
    }

    @Test
    @Tag("TC-31")
    void TC31_missingKey_isRejectedWith400AndNothingIsStored() throws Exception {
        Customer a = api.newCustomerWithBalance("500.00");
        Customer b = api.newCustomer();

        assertProblem(send(a, b, "100.00", null), 400, "IDEMPOTENCY_KEY_MISSING");

        assertThat(countTransactionsOfUser(a.userId())).as("only the deposit").isEqualTo(1);
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("0.00");
    }

    @Test
    @Tag("TC-31")
    void TC31_theKeyBelongsToTheUser_anotherUserMayUseTheSameValue() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        Customer b = api.newCustomerWithBalance("100.00");
        String key = newKey();

        send(a, b, "10.00", key).andExpect(status().isCreated());
        send(b, a, "10.00", key).andExpect(status().isCreated());

        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("100.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("100.00");
    }

    @Test
    @Tag("TC-31")
    void TC31_tenParallelRequestsWithSameKey_createExactlyOneTransaction() throws Exception {
        Customer a = api.newCustomerWithBalance("500.00");
        Customer b = api.newCustomer();
        String key = newKey();

        List<Callable<Outcome>> tasks = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            tasks.add(() -> {
                MvcResult result = send(a, b, "100.00", key).andReturn();
                int status = result.getResponse().getStatus();
                String id = status == 200 || status == 201
                        ? JsonPath.<String>read(result.getResponse().getContentAsString(), "$.id")
                        : null;
                return new Outcome(status, id);
            });
        }
        List<Outcome> outcomes = Parallel.run(tasks, 10);

        assertThat(outcomes).as(outcomes.toString()).filteredOn(o -> o.status() == 201).hasSize(1);
        assertThat(outcomes).as(outcomes.toString()).filteredOn(o -> o.status() == 200).hasSize(9);
        assertThat(outcomes).extracting(Outcome::transactionId).containsOnly(outcomes.getFirst().transactionId());
        assertThat(countRows("SELECT count(*) FROM transactions WHERE initiated_by_user_id = ? AND idempotency_key = ?",
                a.userId(), key)).isEqualTo(1);
        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("400.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("100.00");
    }

    /** @param key null to send no Idempotency-Key header */
    private ResultActions send(Customer from, Customer to, String amount, String key) throws Exception {
        return api.transfer(from.token(), from.personalAccountId(), to.iban(), RECIPIENT_NAME, null, amount, key);
    }

}
