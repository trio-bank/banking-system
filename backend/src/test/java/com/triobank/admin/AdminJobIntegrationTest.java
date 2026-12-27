package com.triobank.admin;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.body;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.TestDataFactory;
import java.math.BigDecimal;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.ResultActions;

/**
 * The local and demo profiles turn the endpoints on; the flag is set directly so the demo data isn't needed.
 * The changed property gives this class its own database, so the only savings accounts are the ones made here.
 */
@TestPropertySource(properties = "features.demo-jobs-endpoint=true")
class AdminJobIntegrationTest extends ApiTestBase {

    private static final String ACCRUAL = "interest-accrual";
    private static final String CAPITALIZATION = "interest-capitalization";

    @Test
    void accrualThenCapitalizationAndRunningTwiceChangesNothing() throws Exception {
        String admin = newAdminBearer();
        Customer anna = api.newCustomerWithBalance("10000.00");
        UUID savingsId = api.openAccountId(anna.token(), SAVINGS, null);
        String iban = JsonPath.read(body(api.account(anna.token(), savingsId)), "$.iban");
        api.transfer(anna.token(), anna.personalAccountId(), iban, null, null, "10000.00", newKey())
                .andExpect(status().isCreated());
        api.openAccountId(anna.token(), SAVINGS, "Empty savings");

        run(admin, ACCRUAL, "date", "2026-10-30")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.job").value("INTEREST_ACCRUAL"))
                .andExpect(jsonPath("$.parameter").value("2026-10-30"))
                .andExpect(jsonPath("$.processedAccounts").value(1))
                .andExpect(jsonPath("$.skippedAccounts").value(1))
                .andExpect(jsonPath("$.transactionsCreated").value(0))
                .andExpect(jsonPath("$.startedAt").isNotEmpty())
                .andExpect(jsonPath("$.finishedAt").isNotEmpty());
        BigDecimal accrued = accrued(savingsId);
        assertThat(accrued).isPositive();

        run(admin, ACCRUAL, "date", "2026-10-30")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.processedAccounts").value(0))
                .andExpect(jsonPath("$.skippedAccounts").value(2));
        assertThat(accrued(savingsId)).isEqualByComparingTo(accrued);

        run(admin, CAPITALIZATION, "month", "2026-10")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.job").value("INTEREST_CAPITALIZATION"))
                .andExpect(jsonPath("$.parameter").value("2026-10"))
                .andExpect(jsonPath("$.processedAccounts").value(1))
                .andExpect(jsonPath("$.transactionsCreated").value(2));
        BigDecimal balance = api.balance(anna.token(), savingsId);
        assertThat(balance).isGreaterThan(new BigDecimal("10000.00"));
        assertThat(accrued(savingsId)).isEqualByComparingTo("0");

        run(admin, CAPITALIZATION, "month", "2026-10")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.processedAccounts").value(0))
                .andExpect(jsonPath("$.transactionsCreated").value(0));
        assertThat(api.balance(anna.token(), savingsId)).isEqualByComparingTo(balance);
    }

    @Test
    void missingOrInvalidParameterIsMalformed() throws Exception {
        String admin = newAdminBearer();

        assertProblem(run(admin, ACCRUAL, "date", "30.10.2026"), 400, "MALFORMED_REQUEST");
        assertProblem(run(admin, ACCRUAL, "date", "2026-02-30"), 400, "MALFORMED_REQUEST");
        assertProblem(run(admin, ACCRUAL, "date", ""), 400, "MALFORMED_REQUEST");
        assertProblem(run(admin, ACCRUAL, "other", "x"), 400, "MALFORMED_REQUEST");
        assertProblem(run(admin, CAPITALIZATION, "month", "2026-13"), 400, "MALFORMED_REQUEST");
        assertProblem(run(admin, CAPITALIZATION, "month", ""), 400, "MALFORMED_REQUEST");
        assertProblem(run(admin, CAPITALIZATION, "other", "x"), 400, "MALFORMED_REQUEST");
    }

    @Test
    void customerHasNoAccess() throws Exception {
        String customer = TestDataFactory.bearer(api.newCustomer().token());

        assertProblem(run(customer, ACCRUAL, "date", "2026-10-30"), 403, "ACCESS_DENIED");
        assertProblem(run(customer, CAPITALIZATION, "month", "2026-10"), 403, "ACCESS_DENIED");
    }

    private ResultActions run(String bearer, String job, String parameter, String value) throws Exception {
        return mockMvc.perform(post("/api/v1/admin/jobs/" + job).param(parameter, value)
                .header(HttpHeaders.AUTHORIZATION, bearer));
    }

    private BigDecimal accrued(UUID accountId) {
        return jdbc.queryForObject("SELECT accrued_interest FROM accounts WHERE id = ?", BigDecimal.class, accountId);
    }

}
