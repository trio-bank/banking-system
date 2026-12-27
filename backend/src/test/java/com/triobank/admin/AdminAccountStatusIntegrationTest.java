package com.triobank.admin;

import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.TestDataFactory;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

class AdminAccountStatusIntegrationTest extends ApiTestBase {

    private static final String REASON = "Suspicious activity reported by customer";

    private String adminBearer;
    private Customer anna;

    @BeforeEach
    void setUp() throws Exception {
        adminBearer = newAdminBearer();
        anna = api.newCustomerWithBalance("500.00");
    }

    @Test
    @Tag("TC-65")
    void TC65_transferToABlockedAccountIsRefused() throws Exception {
        Customer sender = api.newCustomerWithBalance("100.00");

        change("block", anna.personalAccountId(), reasonJson(REASON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(anna.personalAccountId().toString()))
                .andExpect(jsonPath("$.iban").value(anna.iban()))
                .andExpect(jsonPath("$.balance").value("500.00"))
                .andExpect(jsonPath("$.status").value("BLOCKED"))
                .andExpect(jsonPath("$.statusReason").value(REASON))
                .andExpect(jsonPath("$.customerId").isNotEmpty());

        assertProblem(transfer(sender, anna), 422, "RECIPIENT_ACCOUNT_UNAVAILABLE");
        assertThat(api.balance(sender.token(), sender.personalAccountId())).isEqualByComparingTo("100.00");
        assertThat(countRows("""
                SELECT count(*) FROM audit_events e JOIN users u ON u.id = e.actor_user_id
                WHERE e.action = 'ACCOUNT_BLOCKED' AND e.target_type = 'ACCOUNT' AND e.target_id = ?
                  AND e.actor_role = 'ADMIN' AND u.role = 'ADMIN' AND e.actor_email = u.email
                  AND e.details ->> 'reason' = ? AND e.details ->> 'previousStatus' = 'ACTIVE'
                """, anna.personalAccountId(), REASON)).isEqualTo(1);
    }

    @Test
    void blockedAccountCannotSendOrUseTheAtmUntilUnblocked() throws Exception {
        Customer recipient = api.newCustomer();
        UUID accountId = anna.personalAccountId();
        change("block", accountId, reasonJson(REASON)).andExpect(status().isOk());

        assertProblem(transfer(anna, recipient), 422, "SOURCE_ACCOUNT_UNAVAILABLE");
        assertProblem(api.withdraw(anna.token(), accountId, "50.00", newKey()), 422, "SOURCE_ACCOUNT_UNAVAILABLE");

        change("unblock", accountId, reasonJson("Checked with the customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.statusReason").value("Checked with the customer"));

        transfer(anna, recipient).andExpect(status().isCreated());
        api.withdraw(anna.token(), accountId, "50.00", newKey()).andExpect(status().isCreated());
        api.deposit(anna.token(), accountId, "50.00", newKey()).andExpect(status().isCreated());
        assertThat(countRows("SELECT count(*) FROM audit_events WHERE action = 'ACCOUNT_UNBLOCKED' AND target_id = ?",
                accountId)).isEqualTo(1);
    }

    @Test
    void unblockNeedsNoBody() throws Exception {
        change("block", anna.personalAccountId(), reasonJson(REASON)).andExpect(status().isOk());

        change("unblock", anna.personalAccountId(), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.statusReason").isEmpty());
    }

    @Test
    void invalidTransitionsAreConflicts() throws Exception {
        UUID accountId = anna.personalAccountId();
        assertProblem(change("unblock", accountId, null), 409, "INVALID_STATE_TRANSITION");

        change("block", accountId, reasonJson(REASON)).andExpect(status().isOk());
        assertProblem(change("block", accountId, reasonJson(REASON)), 409, "INVALID_STATE_TRANSITION");
    }

    @Test
    void blockNeedsAReasonOf5To255Characters() throws Exception {
        for (String body : new String[] {"{}", reasonJson("   "), reasonJson("abcd"), reasonJson("x".repeat(256))}) {
            assertProblem(change("block", anna.personalAccountId(), body), 400, "VALIDATION_ERROR");
        }
        assertThat(statusOf(anna.personalAccountId())).isEqualTo("ACTIVE");
    }

    @Test
    void unknownAndSystemAccountsAreNotFound() throws Exception {
        UUID bankCash = jdbc.queryForObject("SELECT id FROM accounts WHERE system_code = 'BANK_CASH'", UUID.class);

        assertProblem(change("block", UUID.randomUUID(), reasonJson(REASON)), 404, "RESOURCE_NOT_FOUND");
        assertProblem(change("block", bankCash, reasonJson(REASON)), 404, "RESOURCE_NOT_FOUND");
        assertThat(statusOf(bankCash)).isEqualTo("ACTIVE");
    }

    @Test
    void customerCannotChangeAccounts() throws Exception {
        assertProblem(change(TestDataFactory.bearer(anna.token()), "block", anna.personalAccountId(),
                reasonJson(REASON)), 403, "ACCESS_DENIED");
        assertThat(statusOf(anna.personalAccountId())).isEqualTo("ACTIVE");
    }

    private ResultActions transfer(Customer from, Customer to) throws Exception {
        return api.transfer(from.token(), from.personalAccountId(), to.iban(), "Anna Nowak", null, "10.00", newKey());
    }

    private ResultActions change(String action, UUID accountId, String body) throws Exception {
        return change(adminBearer, action, accountId, body);
    }

    private ResultActions change(String bearer, String action, UUID accountId, String body) throws Exception {
        var request = post("/api/v1/admin/accounts/{id}/" + action, accountId)
                .header(HttpHeaders.AUTHORIZATION, bearer);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mockMvc.perform(request);
    }

    private String statusOf(UUID accountId) {
        return jdbc.queryForObject("SELECT status FROM accounts WHERE id = ?", String.class, accountId);
    }

    private static String reasonJson(String reason) {
        return "{\"reason\": \"" + reason + "\"}";
    }

}
