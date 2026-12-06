package com.triobank.e2e;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi;
import com.triobank.TestDataFactory;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;


@Tag("e2e")
class ApiJourneyTest extends ApiTestBase {

    /** Journey 1 (TC-01, TC-07): register, log in, see the personal account with a valid IBAN. */
    @Test
    @Tag("TC-01")
    @Tag("TC-07")
    void journey1_register_login_seePersonalAccountWithIban() throws Exception {
        TestDataFactory.RegisteredCustomer registered = data.registerCustomer();
        assertThat(TestDataFactory.isValidPolishIban(registered.iban())).isTrue();

        String token = data.loginAndGetToken(registered.email(), registered.password());

        String body = BankApi.body(api.accounts(token)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].type").value("PERSONAL"))
                .andExpect(jsonPath("$[0].iban").value(registered.iban()))
                .andExpect(jsonPath("$[0].status").value("ACTIVE")));
        assertThat(BankApi.dec(JsonPath.read(body, "$[0].balance"))).isEqualByComparingTo("0.00");

        api.me(token).andExpect(status().isOk()).andExpect(jsonPath("$.email").value(registered.email()));
    }

    /**
     * Journey 2 (TC-34, TC-15, TC-20, TC-32): ATM deposit, open savings, own transfer to savings, history.
     * Complete since sprint 3 (US-10).
     */
    @Test
    @Tag("TC-34")
    @Tag("TC-15")
    @Tag("TC-20")
    @Tag("TC-32")
    void journey2_atmDeposit_openSavings_ownTransfer_history() throws Exception {
        BankApi.Customer c = api.newCustomer();

        api.deposit(c.token(), c.personalAccountId(), "500.00", newKey()).andExpect(status().isCreated());
        UUID savings = api.openAccountId(c.token(), SAVINGS, "Holiday savings");
        String savingsIban = JsonPath.read(
                BankApi.body(api.account(c.token(), savings).andExpect(status().isOk())), "$.iban");

        String accounts = BankApi.body(api.accounts(c.token()).andExpect(status().isOk()));
        List<String> names = JsonPath.read(accounts, "$[*].name");
        assertThat(names).hasSize(2).contains("Holiday savings");
        assertThat(api.balance(c.token(), c.personalAccountId())).isEqualByComparingTo("500.00");
        assertThat(api.balance(c.token(), savings)).isEqualByComparingTo("0.00");

        api.transfer(c.token(), c.personalAccountId(), savingsIban, null, null, "200.00", newKey())
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.type").value("OWN_TRANSFER"));

        assertThat(api.balance(c.token(), c.personalAccountId())).isEqualByComparingTo("300.00");
        assertThat(api.balance(c.token(), savings)).isEqualByComparingTo("200.00");
        api.history(c.token(), c.personalAccountId(), 0, 20)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[0].type").value("OWN_TRANSFER"))
                .andExpect(jsonPath("$.content[0].direction").value("OUTGOING"))
                .andExpect(jsonPath("$.content[0].balanceAfter").value("300.00"))
                .andExpect(jsonPath("$.content[1].type").value("CASH_DEPOSIT"))
                .andExpect(jsonPath("$.content[1].direction").value("INCOMING"))
                .andExpect(jsonPath("$.content[1].balanceAfter").value("500.00"));
        api.history(c.token(), savings, 0, 20)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].type").value("OWN_TRANSFER"))
                .andExpect(jsonPath("$.content[0].direction").value("INCOMING"))
                .andExpect(jsonPath("$.content[0].balanceAfter").value("200.00"));
    }

    /**
     * Journey 3 (TC-23, TC-33): customer A pays customer B; B logs in (a second "browser") and sees the
     * incoming transfer and its details; a stranger can't open the transaction.
     */
    @Test
    @Tag("TC-23")
    @Tag("TC-33")
    void journey3_customerAPaysCustomerB_bothSeeTheTransfer() throws Exception {
        BankApi.Customer a = api.newCustomerWithBalance("1000.00");
        BankApi.Customer b = api.newCustomer();
        BankApi.Customer stranger = api.newCustomer();

        UUID transactionId = BankApi.idOf(api.transfer(a.token(), a.personalAccountId(), b.iban(), "Jan Kowalski",
                "Dinner", "150.00", newKey()).andExpect(status().isCreated()));

        String bToken = data.loginAndGetToken(b.email(), b.password());
        assertThat(api.balance(bToken, b.personalAccountId())).isEqualByComparingTo("150.00");
        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("850.00");
        api.history(bToken, b.personalAccountId(), 0, 20)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].transactionId").value(transactionId.toString()))
                .andExpect(jsonPath("$.content[0].type").value("INTERNAL_TRANSFER"))
                .andExpect(jsonPath("$.content[0].direction").value("INCOMING"))
                .andExpect(jsonPath("$.content[0].balanceAfter").value("150.00"))
                .andExpect(jsonPath("$.content[0].counterpartyIban").value(a.iban()));
        api.transaction(bToken, transactionId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amount").value("150.00"))
                .andExpect(jsonPath("$.title").value("Dinner"))
                .andExpect(jsonPath("$.recipient.iban").value(b.iban()));

        assertProblem(api.transaction(stranger.token(), transactionId), 404, "RESOURCE_NOT_FOUND");
    }

    /**
     * Journey 4 (TC-24): a transfer with too little money is rejected with a clear code and nothing moves;
     * the UI shows the friendly message from this code. The customer fixes the amount and sends again.
     */
    @Test
    @Tag("TC-24")
    void journey4_insufficientFunds_isRejected_thenTheCorrectedTransferWorks() throws Exception {
        BankApi.Customer a = api.newCustomerWithBalance("100.00");
        BankApi.Customer b = api.newCustomer();

        assertProblem(api.transfer(a.token(), a.personalAccountId(), b.iban(), "Jan Kowalski", null, "100.01",
                newKey()), 422, "INSUFFICIENT_FUNDS");

        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("100.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("0.00");
        api.history(a.token(), a.personalAccountId(), 0, 20)
                .andExpect(jsonPath("$.totalElements").value(1));
        api.history(b.token(), b.personalAccountId(), 0, 20)
                .andExpect(jsonPath("$.totalElements").value(0));

        api.transfer(a.token(), a.personalAccountId(), b.iban(), "Jan Kowalski", null, "100.00", newKey())
                .andExpect(status().isCreated());
        assertThat(api.balance(a.token(), a.personalAccountId())).isEqualByComparingTo("0.00");
        assertThat(api.balance(b.token(), b.personalAccountId())).isEqualByComparingTo("100.00");
    }

}
