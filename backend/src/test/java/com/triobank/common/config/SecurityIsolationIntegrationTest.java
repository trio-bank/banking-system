package com.triobank.common.config;

import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.idOf;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.TestDataFactory;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Ownership and role checks on the real customer endpoints (docs/09-testing.md §4.3, TC-40…43).
 * Token and role mechanics are in SecurityIntegrationTest; here every customer endpoint is called by the wrong person.
 * The admin endpoints (D1…D15) do not exist yet: "customer token on an admin endpoint" is checked in
 * SecurityIntegrationTest.TC41 with a test controller. Add the real admin endpoints to this class in sprint 4.
 */
class SecurityIsolationIntegrationTest extends ApiTestBase {

    /** Ids of the resource that is being attacked, and a valid IBAN to use as a transfer target. */
    private record Target(UUID accountId, UUID transactionId, String validIban) {
    }

    private interface Request {
        MockHttpServletRequestBuilder build(Target target);
    }

    private record Endpoint(String name, Request request) {
        @Override
        public String toString() {
            return name;
        }
    }

    /** Customer endpoints that work on a resource with an id. */
    static Stream<Endpoint> resourceEndpoints() {
        return Stream.of(
                new Endpoint("GET /accounts/{id}", t -> get("/api/v1/accounts/" + t.accountId())),
                new Endpoint("GET /accounts/{id}/history",
                        t -> get("/api/v1/accounts/" + t.accountId() + "/history")),
                new Endpoint("PATCH /accounts/{id}", t -> patch("/api/v1/accounts/" + t.accountId())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Hacked\"}")),
                new Endpoint("GET /transactions/{id}", t -> get("/api/v1/transactions/" + t.transactionId())),
                new Endpoint("POST /transfers", t -> post("/api/v1/transfers")
                        .header("Idempotency-Key", newKey()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sourceAccountId\":\"" + t.accountId() + "\",\"targetIban\":\""
                                + t.validIban() + "\",\"recipientName\":\"Jan Kowalski\",\"amount\":10.00}")),
                new Endpoint("POST /atm/deposits", t -> cash("deposits", t)),
                new Endpoint("POST /atm/withdrawals", t -> cash("withdrawals", t)));
    }

    /** All customer endpoints, including the ones without an id. */
    static Stream<Endpoint> customerEndpoints() {
        return Stream.concat(resourceEndpoints(), Stream.of(new Endpoint("GET /accounts", t -> get("/api/v1/accounts"))));
    }

    // ------------------------------------------------------------------ TC-40

    @ParameterizedTest(name = "{0}")
    @MethodSource("resourceEndpoints")
    @Tag("TC-40")
    void TC40_foreignResource_returns404AndChangesNothing(Endpoint endpoint) throws Exception {
        Customer owner = api.newCustomerWithBalance("100.00");
        Customer third = api.newCustomer();
        Customer intruder = api.newCustomer();
        UUID transactionId = idOf(api.transfer(owner.token(), owner.personalAccountId(), third.iban(),
                "Jan Kowalski", null, "10.00", newKey()).andExpect(status().isCreated()));
        Target target = new Target(owner.personalAccountId(), transactionId, intruder.iban());

        assertProblem(mockMvc.perform(endpoint.request().build(target)
                        .header(HttpHeaders.AUTHORIZATION, TestDataFactory.bearer(intruder.token()))),
                404, "RESOURCE_NOT_FOUND");

        assertThat(api.balance(owner.token(), owner.personalAccountId())).isEqualByComparingTo("90.00");
        assertThat(api.balance(intruder.token(), intruder.personalAccountId())).isEqualByComparingTo("0.00");
    }

    // ------------------------------------------------------------------ TC-41

    @ParameterizedTest(name = "{0}")
    @MethodSource("customerEndpoints")
    @Tag("TC-41")
    void TC41_adminOnCustomerEndpoint_returns403(Endpoint endpoint) throws Exception {
        Customer owner = api.newCustomerWithBalance("100.00");
        Target target = new Target(owner.personalAccountId(), UUID.randomUUID(), owner.iban());

        assertProblem(mockMvc.perform(endpoint.request().build(target)
                .header(HttpHeaders.AUTHORIZATION, newAdminBearer())), 403, "ACCESS_DENIED");

        assertThat(api.balance(owner.token(), owner.personalAccountId())).isEqualByComparingTo("100.00");
    }

    // ------------------------------------------------------------------ TC-42

    @ParameterizedTest(name = "{0}")
    @MethodSource("customerEndpoints")
    @Tag("TC-42")
    void TC42_withoutToken_returns401(Endpoint endpoint) throws Exception {
        Customer owner = api.newCustomerWithBalance("100.00");
        Target target = new Target(owner.personalAccountId(), UUID.randomUUID(), owner.iban());

        assertProblem(mockMvc.perform(endpoint.request().build(target)), 401, "UNAUTHENTICATED");
    }

    // ------------------------------------------------------------------ TC-43

    /**
     * The token is taken right after login and has not been used before the block, so a cache of user statuses
     * (planned for sprint 4, "within 30 s") can't hide the result. If this fails, the filter only checks that the
     * user exists and not the status: raise a [BUG] and link it to the sprint 4 security hardening task.
     */
    @Test
    @Tag("TC-43")
    void TC43_tokenOfBlockedUser_isRejected() throws Exception {
        Customer customer = api.newCustomer();

        jdbc.update("UPDATE users SET status = 'BLOCKED' WHERE id = ?", customer.userId());

        assertProblem(api.accounts(customer.token()), 401, "UNAUTHENTICATED");
    }

    private static MockHttpServletRequestBuilder cash(String operation, Target target) {
        return post("/api/v1/atm/" + operation)
                .header("Idempotency-Key", newKey()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"accountId\":\"" + target.accountId() + "\",\"amount\":10.00}");
    }

}
