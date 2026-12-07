package com.triobank.admin;

import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.AbstractIntegrationTest;
import com.triobank.TestDataFactory;
import java.util.Locale;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** Other test classes add customers to the same database, so every search here uses data unique to the test. */
class AdminCustomerIntegrationTest extends AbstractIntegrationTest {

    private static final String CUSTOMERS = "/api/v1/admin/customers";

    private String adminBearer;

    @BeforeEach
    void setUp() {
        adminBearer = newAdminBearer();
    }

    @Test
    void TC60_findsCustomerByPeselFragmentEmailNumberAndName() throws Exception {
        Registered anna = register("Anna", uniqueName());

        for (String query : new String[] {
                anna.pesel().substring(3),                      // PESEL fragment
                anna.email().substring(5, 25).toUpperCase(Locale.ROOT), // part of the email, other case
                anna.customerNumber(),
                anna.lastName().toLowerCase(Locale.ROOT),
                "anna " + anna.lastName().substring(0, 4)}) {   // "first last"
            search("query", query)
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalElements").value(1))
                    .andExpect(jsonPath("$.content[0].customerId").value(anna.customerId()))
                    .andExpect(jsonPath("$.content[0].userId").value(anna.userId()))
                    .andExpect(jsonPath("$.content[0].customerNumber").value(anna.customerNumber()))
                    .andExpect(jsonPath("$.content[0].firstName").value("Anna"))
                    .andExpect(jsonPath("$.content[0].lastName").value(anna.lastName()))
                    .andExpect(jsonPath("$.content[0].email").value(anna.email()))
                    .andExpect(jsonPath("$.content[0].userStatus").value("ACTIVE"))
                    .andExpect(jsonPath("$.content[0].accountsCount").value(1))
                    .andExpect(jsonPath("$.content[0].createdAt").isNotEmpty())
                    .andExpect(jsonPath("$.content[0].pesel").doesNotExist());
        }
    }

    @Test
    void TC60_resultsArePagedAndOrderedByName() throws Exception {
        String lastName = uniqueName();
        register("Cezary", lastName);
        register("Adam", lastName);
        register("Barbara", lastName);

        search("query", lastName, "size", "2")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[*].firstName").value(containsInAnyOrder("Adam", "Barbara")))
                .andExpect(jsonPath("$.content[0].firstName").value("Adam"))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(2))
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.totalPages").value(2));
        search("query", lastName, "size", "2", "page", "1")
                .andExpect(jsonPath("$.content", hasSize(1)))
                .andExpect(jsonPath("$.content[0].firstName").value("Cezary"));
    }

    @Test
    void filtersByUserStatus() throws Exception {
        String lastName = uniqueName();
        Registered blocked = register("Anna", lastName);
        register("Ewa", lastName);
        jdbc.update("UPDATE users SET status = 'BLOCKED', status_reason = 'Test' WHERE id = ?::uuid", blocked.userId());

        search("query", lastName, "userStatus", "BLOCKED")
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].userId").value(blocked.userId()))
                .andExpect(jsonPath("$.content[0].userStatus").value("BLOCKED"));
        search("query", lastName, "userStatus", "ACTIVE")
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].firstName").value("Ewa"));
    }

    @Test
    void withoutQueryListsEveryone() throws Exception {
        register("Anna", uniqueName());

        search("size", "1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content", hasSize(1)))
                .andExpect(jsonPath("$.totalElements").value(greaterThanOrEqualTo(1)));
    }

    @Test
    void wildcardsInQueryMatchOnlyThemselves() throws Exception {
        register("Anna", uniqueName());

        search("query", "%%").andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        search("query", "__").andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test
    void TC61_detailsShowFullPeselUserAndAllAccounts() throws Exception {
        Registered anna = register("Anna", uniqueName());
        String annaBearer = TestDataFactory.bearer(data.loginAndGetToken(anna.email(), TestDataFactory.PASSWORD));
        String savingsId = JsonPath.read(mockMvc.perform(post("/api/v1/accounts")
                        .header(HttpHeaders.AUTHORIZATION, annaBearer)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"productCode\": \"SAVINGS_STANDARD\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
        jdbc.update("UPDATE accounts SET status = 'BLOCKED', status_reason = 'Under investigation' WHERE id = ?::uuid",
                savingsId);
        data.login(anna.email(), TestDataFactory.WRONG_PASSWORD);

        mockMvc.perform(get(CUSTOMERS + "/{id}", anna.customerId()).header(HttpHeaders.AUTHORIZATION, adminBearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.customer.id").value(anna.customerId()))
                .andExpect(jsonPath("$.customer.customerNumber").value(anna.customerNumber()))
                .andExpect(jsonPath("$.customer.pesel").value(anna.pesel()))
                .andExpect(jsonPath("$.customer.peselMasked").value("*******" + anna.pesel().substring(7)))
                .andExpect(jsonPath("$.customer.email").value(anna.email()))
                .andExpect(jsonPath("$.customer.address.city").value("Opole"))
                .andExpect(jsonPath("$.user.id").value(anna.userId()))
                .andExpect(jsonPath("$.user.status").value("ACTIVE"))
                .andExpect(jsonPath("$.user.failedLoginAttempts").value(1))
                .andExpect(jsonPath("$.user.passwordHash").doesNotExist())
                .andExpect(jsonPath("$.accounts", hasSize(2)))
                .andExpect(jsonPath("$.accounts[0].type").value("PERSONAL"))
                .andExpect(jsonPath("$.accounts[0].iban").value(anna.iban()))
                .andExpect(jsonPath("$.accounts[0].balance").value("0.00"))
                .andExpect(jsonPath("$.accounts[0].customerId").value(anna.customerId()))
                .andExpect(jsonPath("$.accounts[1].id").value(savingsId))
                .andExpect(jsonPath("$.accounts[1].status").value("BLOCKED"))
                .andExpect(jsonPath("$.accounts[1].statusReason").value("Under investigation"));

        search("query", anna.lastName()).andExpect(jsonPath("$.content[0].accountsCount").value(2));
    }

    @Test
    void unknownCustomerIsNotFound() throws Exception {
        mockMvc.perform(get(CUSTOMERS + "/{id}", UUID.randomUUID()).header(HttpHeaders.AUTHORIZATION, adminBearer))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void badSearchParametersAreRejected() throws Exception {
        for (String query : new String[] {"a", "  a  "}) {
            search("query", query)
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.errors[0].field").value("query"))
                    .andExpect(jsonPath("$.errors[0].code").value("TOO_SHORT"));
        }
        search("query", "x".repeat(101))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].code").value("TOO_LONG"));
        search("size", "101").andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        search("page", "-1").andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        search("userStatus", "SLEEPING")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
        mockMvc.perform(get(CUSTOMERS + "/not-a-uuid").header(HttpHeaders.AUTHORIZATION, adminBearer))
                .andExpect(status().isBadRequest());
    }

    @Test
    void customerCannotUseAdminCustomerEndpoints() throws Exception {
        Registered anna = register("Anna", uniqueName());
        String annaBearer = TestDataFactory.bearer(data.loginAndGetToken(anna.email(), TestDataFactory.PASSWORD));

        mockMvc.perform(get(CUSTOMERS).header(HttpHeaders.AUTHORIZATION, annaBearer))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        mockMvc.perform(get(CUSTOMERS + "/{id}", anna.customerId()).header(HttpHeaders.AUTHORIZATION, annaBearer))
                .andExpect(status().isForbidden());
    }

    private ResultActions search(String... params) throws Exception {
        var request = get(CUSTOMERS).header(HttpHeaders.AUTHORIZATION, adminBearer);
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return mockMvc.perform(request);
    }

    private Registered register(String firstName, String lastName) throws Exception {
        String email = TestDataFactory.uniqueEmail();
        String pesel = TestDataFactory.uniquePesel();
        String json = TestDataFactory.registerJson(email, TestDataFactory.PASSWORD, pesel, "")
                .replace("\"firstName\": \"" + TestDataFactory.FIRST_NAME + "\"", "\"firstName\": \"" + firstName + "\"")
                .replace("\"lastName\": \"" + TestDataFactory.LAST_NAME + "\"", "\"lastName\": \"" + lastName + "\"");
        String body = mockMvc.perform(TestDataFactory.registerRequest(json))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String userId = JsonPath.read(body, "$.userId");
        String customerId = jdbc.queryForObject("SELECT id::text FROM customers WHERE user_id = ?::uuid",
                String.class, userId);
        return new Registered(userId, customerId, JsonPath.read(body, "$.customerNumber"), email, pesel, lastName,
                JsonPath.read(body, "$.account.iban"));
    }

    /** A last name nobody else in the database has: letters only, as names allow. */
    private static String uniqueName() {
        StringBuilder name = new StringBuilder("Q");
        for (char c : UUID.randomUUID().toString().replace("-", "").substring(0, 12).toCharArray()) {
            name.append((char) ('a' + Character.digit(c, 16)));
        }
        return name.toString();
    }

    private record Registered(String userId, String customerId, String customerNumber, String email, String pesel,
                              String lastName, String iban) {
    }

}
