package com.triobank.admin;

import static com.triobank.BankApi.assertProblem;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.triobank.AbstractIntegrationTest;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;

/** The test profile leaves the job endpoints off, like any environment other than local and demo. */
class AdminJobDisabledIntegrationTest extends AbstractIntegrationTest {

    @Test
    @Tag("TC-68")
    void TC68_jobEndpointsAreDisabled() throws Exception {
        String admin = newAdminBearer();
        String runs = "SELECT count(*) FROM audit_events WHERE target_type = 'JOB'";
        long before = countRows(runs);

        for (String path : new String[] {"interest-accrual?date=2026-10-23", "interest-capitalization?month=2026-10",
                "interest-accrual", "interest-capitalization?month=wrong"}) {
            assertProblem(mockMvc.perform(post("/api/v1/admin/jobs/" + path)
                    .header(HttpHeaders.AUTHORIZATION, admin)), 404, "FEATURE_DISABLED");
        }
        assertThat(countRows(runs)).isEqualTo(before);
    }

}
