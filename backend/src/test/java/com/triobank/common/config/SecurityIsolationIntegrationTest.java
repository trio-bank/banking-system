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

   
    @Test
    @Tag("TC-43")
    void TC43_tokenOfBlockedUser_isRejectedWhenTheStatusIsNotCached() throws Exception {
        TestDataFactory.RegisteredCustomer registered = data.registerCustomer();
        String token = data.loginAndGetToken(registered.email(), registered.password());

        jdbc.update("UPDATE users SET status = 'BLOCKED' WHERE id = ?", registered.userId());

        assertProblem(api.accounts(token), 401, "UNAUTHENTICATED");
    }

    private static MockHttpServletRequestBuilder cash(String operation, Target target) {
        return post("/api/v1/atm/" + operation)
                .header("Idempotency-Key", newKey()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"accountId\":\"" + target.accountId() + "\",\"amount\":10.00}");
    }

}
