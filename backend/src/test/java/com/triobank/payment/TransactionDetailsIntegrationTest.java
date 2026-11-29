package com.triobank.payment;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.body;
import static com.triobank.BankApi.idOf;
import static com.triobank.BankApi.newKey;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.TestDataFactory;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;

/** US-13 transaction details. */
class TransactionDetailsIntegrationTest extends ApiTestBase {

    private static final String SENDER_NAME = TestDataFactory.FIRST_NAME + " " + TestDataFactory.LAST_NAME;
    private static final String RECIPIENT_NAME = "Jan Kowalski";

    // ------------------------------------------------------------------ TC-33

    @Test
    @Tag("TC-33")
    void TC33_senderSeesTheirTransaction() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        Customer b = api.newCustomer();
        UUID id = sendToCustomer(a, b);

        api.transaction(a.token(), id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.reference").isNotEmpty())
                .andExpect(jsonPath("$.type").value("INTERNAL_TRANSFER"))
                .andExpect(jsonPath("$.status").value("COMPLETED"))
                .andExpect(jsonPath("$.channel").value("WEB"))
                .andExpect(jsonPath("$.amount").value("25.00"))
                .andExpect(jsonPath("$.currency").value("PLN"))
                .andExpect(jsonPath("$.title").value("Rent"))
                .andExpect(jsonPath("$.sender.name").value(SENDER_NAME))
                .andExpect(jsonPath("$.sender.iban").value(a.iban()))
                .andExpect(jsonPath("$.sender.ownAccount").value(true))
                .andExpect(jsonPath("$.recipient.name").value(RECIPIENT_NAME))
                .andExpect(jsonPath("$.recipient.iban").value(b.iban()))
                .andExpect(jsonPath("$.recipient.ownAccount").value(false))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andExpect(jsonPath("$.bookedAt").isNotEmpty());
    }

    @Test
    @Tag("TC-33")
    void TC33_recipientSeesTheSameTransactionFromTheirSide() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        Customer b = api.newCustomer();
        UUID id = sendToCustomer(a, b);

        api.transaction(b.token(), id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.sender.iban").value(a.iban()))
                .andExpect(jsonPath("$.sender.ownAccount").value(false))
                .andExpect(jsonPath("$.recipient.iban").value(b.iban()))
                .andExpect(jsonPath("$.recipient.ownAccount").value(true));
    }

    @Test
    @Tag("TC-33")
    void TC33_ownTransfer_bothSidesAreOwn() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        UUID savingsId = api.openAccountId(a.token(), SAVINGS, "Savings");
        String savingsIban = JsonPath.read(body(api.account(a.token(), savingsId)), "$.iban");
        UUID id = idOf(api.transfer(a.token(), a.personalAccountId(), savingsIban, null, null, "10.00", newKey())
                .andExpect(status().isCreated()));

        api.transaction(a.token(), id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("OWN_TRANSFER"))
                .andExpect(jsonPath("$.sender.ownAccount").value(true))
                .andExpect(jsonPath("$.recipient.iban").value(savingsIban))
                .andExpect(jsonPath("$.recipient.ownAccount").value(true));
    }

    @Test
    @Tag("TC-33")
    void TC33_namesAreTheOnesSavedWithTheTransaction() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        Customer b = api.newCustomer();
        UUID id = sendToCustomer(a, b);
        jdbc.update("UPDATE customers SET last_name = 'Changed' WHERE user_id = ?", a.userId());

        api.transaction(b.token(), id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sender.name").value(SENDER_NAME));
    }

    @Test
    @Tag("TC-33")
    void TC33_atmDeposit_showsTheBankAsSender() throws Exception {
        Customer a = api.newCustomer();
        UUID id = idOf(api.deposit(a.token(), a.personalAccountId(), "200.00", newKey())
                .andExpect(status().isCreated()));

        api.transaction(a.token(), id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("CASH_DEPOSIT"))
                .andExpect(jsonPath("$.channel").value("ATM"))
                .andExpect(jsonPath("$.sender.name").value("Trio Bank"))
                .andExpect(jsonPath("$.sender.iban").doesNotExist())
                .andExpect(jsonPath("$.sender.ownAccount").value(false))
                .andExpect(jsonPath("$.recipient.iban").value(a.iban()))
                .andExpect(jsonPath("$.recipient.ownAccount").value(true));
    }

    // ------------------------------------------------------------------ TC-40

    @Test
    @Tag("TC-40")
    void TC40_transactionOfOtherCustomers_isNotFound() throws Exception {
        Customer a = api.newCustomerWithBalance("100.00");
        Customer b = api.newCustomer();
        Customer stranger = api.newCustomer();
        UUID id = sendToCustomer(a, b);

        assertProblem(api.transaction(stranger.token(), id), 404, "RESOURCE_NOT_FOUND");
    }

    @Test
    @Tag("TC-40")
    void TC40_atmOperationOfAnotherCustomer_isNotFound() throws Exception {
        Customer a = api.newCustomer();
        Customer stranger = api.newCustomer();
        UUID id = idOf(api.deposit(a.token(), a.personalAccountId(), "50.00", newKey())
                .andExpect(status().isCreated()));

        // the other side is a bank account without a customer, it must not match anyone
        assertProblem(api.transaction(stranger.token(), id), 404, "RESOURCE_NOT_FOUND");
    }

    @Test
    void unknownTransaction_isNotFound() throws Exception {
        Customer a = api.newCustomer();

        assertProblem(api.transaction(a.token(), UUID.randomUUID()), 404, "RESOURCE_NOT_FOUND");
    }

    @Test
    void malformedId_isBadRequest() throws Exception {
        Customer a = api.newCustomer();

        mockMvc.perform(get("/api/v1/transactions/not-a-uuid")
                        .header(HttpHeaders.AUTHORIZATION, TestDataFactory.bearer(a.token())))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
    }

    // ----------------------------------------------------------------- helpers

    private UUID sendToCustomer(Customer from, Customer to) throws Exception {
        return idOf(api.transfer(from.token(), from.personalAccountId(), to.iban(), RECIPIENT_NAME, "Rent",
                "25.00", newKey()).andExpect(status().isCreated()));
    }

}
