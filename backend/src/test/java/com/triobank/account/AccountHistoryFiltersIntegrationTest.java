package com.triobank.account;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.body;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.TestDataFactory;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.ResultActions;

/**
 * US-12 history filters. Anna's personal account gets five operations around Warsaw midnights
 * (November, so Warsaw is UTC+1):
 * <pre>
 *  1. 09.11 23:59  CASH_DEPOSIT       +1000.00
 *  2. 10.11 00:01  CASH_WITHDRAWAL     -100.00
 *  3. 10.11 23:59  INTERNAL_TRANSFER    -50.00  (to Jan)
 *  4. 11.11 00:01  INTERNAL_TRANSFER    +20.00  (from Jan)
 *  5. 12.11 12:00  OWN_TRANSFER         -10.00  (to her savings)
 * </pre>
 */
class AccountHistoryFiltersIntegrationTest extends ApiTestBase {

    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");

    // Tests only read, and the database is not cleaned between tests, so the operations are made once
    // for the whole class instead of registering two customers again for every case.
    private static Customer anna;
    private static Customer jan;

    @BeforeEach
    void fiveOperationsAroundMidnight() throws Exception {
        if (anna != null) {
            return;
        }
        anna = api.newCustomer();
        jan = api.newCustomer();
        UUID savingsId = api.openAccountId(anna.token(), SAVINGS, "Savings");
        String savingsIban = JsonPath.read(body(api.account(anna.token(), savingsId)), "$.iban");

        at("2026-11-09T23:59");
        api.deposit(anna.token(), anna.personalAccountId(), "1000.00", newKey()).andExpect(status().isCreated());
        at("2026-11-10T00:01");
        api.withdraw(anna.token(), anna.personalAccountId(), "100.00", newKey()).andExpect(status().isCreated());
        at("2026-11-10T23:59");
        api.transfer(anna.token(), anna.personalAccountId(), jan.iban(), "Jan Kowalski", null, "50.00", newKey())
                .andExpect(status().isCreated());
        at("2026-11-11T00:01");
        api.transfer(jan.token(), jan.personalAccountId(), anna.iban(), "Anna Nowak", null, "20.00", newKey())
                .andExpect(status().isCreated());
        at("2026-11-12T12:00");
        api.transfer(anna.token(), anna.personalAccountId(), savingsIban, null, null, "10.00", newKey())
                .andExpect(status().isCreated());
    }

    // ------------------------------------------------------------------ TC-32

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            ''                                                          | 10.00 20.00 50.00 100.00 1000.00
            from=2026-11-10&to=2026-11-10                               | 50.00 100.00
            from=2026-11-11                                             | 10.00 20.00
            to=2026-11-09                                               | 1000.00
            from=2026-11-13                                             | ''
            direction=INCOMING                                          | 20.00 1000.00
            direction=OUTGOING                                          | 10.00 50.00 100.00
            type=INTERNAL_TRANSFER                                      | 20.00 50.00
            type=INTERNAL_TRANSFER&type=OWN_TRANSFER                    | 10.00 20.00 50.00
            from=2026-11-10&to=2026-11-11&direction=OUTGOING&type=INTERNAL_TRANSFER&type=CASH_WITHDRAWAL | 50.00 100.00
            """)
    @Tag("TC-32")
    void TC32_filtersAloneAndCombined(String query, String expectedAmounts) throws Exception {
        List<String> expected = expectedAmounts.isBlank() ? List.of() : Arrays.asList(expectedAmounts.split(" "));

        String json = body(history(query + "&size=100").andExpect(status().isOk()));

        List<String> amounts = JsonPath.read(json, "$.content[*].amount");
        assertThat(amounts).as("newest first").containsExactlyElementsOf(expected);
        assertThat((Integer) JsonPath.read(json, "$.totalElements")).isEqualTo(expected.size());
    }

    @Test
    @Tag("TC-32")
    void TC32_wholeWarsawDay_includesBothEndsAndNothingAcrossMidnight() throws Exception {
        history("from=2026-11-10&to=2026-11-10")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].type").value("INTERNAL_TRANSFER"))
                .andExpect(jsonPath("$.content[0].createdAt").value(startsWith("2026-11-10T22:59:")))
                .andExpect(jsonPath("$.content[1].type").value("CASH_WITHDRAWAL"))
                .andExpect(jsonPath("$.content[1].createdAt").value(startsWith("2026-11-09T23:01:")));
    }

    @Test
    @Tag("TC-32")
    void TC32_filtersWorkWithPagesAndKeepTheRealBalance() throws Exception {
        String query = "from=2026-11-10&to=2026-11-11&direction=OUTGOING"
                + "&type=INTERNAL_TRANSFER&type=CASH_WITHDRAWAL";

        history(query + "&page=0&size=1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].amount").value("50.00"))
                .andExpect(jsonPath("$.content[0].direction").value("OUTGOING"))
                .andExpect(jsonPath("$.content[0].balanceAfter").value("850.00"))
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.totalPages").value(2));
        history(query + "&page=1&size=1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].amount").value("100.00"))
                .andExpect(jsonPath("$.content[0].balanceAfter").value("900.00"));
    }

    @Test
    @Tag("TC-32")
    void TC32_sameFromAndTo_isOneDay() throws Exception {
        history("from=2026-11-09&to=2026-11-09")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    // -------------------------------------------------------------- errors

    @Test
    void toBeforeFrom_isFieldError() throws Exception {
        history("from=2026-11-11&to=2026-11-10")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors.length()").value(1))
                .andExpect(jsonPath("$.errors[0].field").value("to"))
                .andExpect(jsonPath("$.errors[0].code").value("OUT_OF_RANGE"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"type=TRANSFER", "type=INTERNAL_TRANSFER&type=nope", "direction=IN",
            "direction=incoming", "from=10.11.2026", "to=2026-13-01"})
    void unknownValueOrBadDate_isMalformed(String query) throws Exception {
        assertProblem(history(query), 400, "MALFORMED_REQUEST");
    }

    @Test
    @Tag("TC-40")
    void TC40_otherCustomersAccountWithFilters_isNotFound() throws Exception {
        assertProblem(mockMvc.perform(get("/api/v1/accounts/" + jan.personalAccountId()
                        + "/history?direction=INCOMING&from=2026-11-01")
                        .header(HttpHeaders.AUTHORIZATION, TestDataFactory.bearer(anna.token()))),
                404, "RESOURCE_NOT_FOUND");
    }

    // ----------------------------------------------------------------- helpers

    /** Moves the clock to this Warsaw date and time. */
    private void at(String warsawDateTime) {
        Instant target = LocalDateTime.parse(warsawDateTime).atZone(WARSAW).toInstant();
        clock.setOffset(Duration.between(Instant.now(), target));
    }

    private ResultActions history(String query) throws Exception {
        return mockMvc.perform(get("/api/v1/accounts/" + anna.personalAccountId() + "/history?" + query)
                .header(HttpHeaders.AUTHORIZATION, TestDataFactory.bearer(anna.token())));
    }

}
