package com.triobank.common.config;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.triobank.AbstractIntegrationTest;
import com.triobank.TestDataFactory;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.ResultActions;

class SecurityHeadersIntegrationTest extends AbstractIntegrationTest {

    @Test
    void successfulApiResponseHasSecurityHeaders() throws Exception {
        String bearer = TestDataFactory.bearer(data.loginAndGetToken(data.registerCustomer().email(),
                TestDataFactory.PASSWORD));

        expectSecurityHeaders(mockMvc.perform(get("/api/v1/me").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk()));
    }

    @Test
    void errorResponseHasSecurityHeaders() throws Exception {
        expectSecurityHeaders(mockMvc.perform(get("/api/v1/me")).andExpect(status().isUnauthorized()));
    }

    @Test
    void noHstsOutsideDemo() throws Exception {
        mockMvc.perform(get("/api/v1/me").secure(true))
                .andExpect(header().doesNotExist("Strict-Transport-Security"));
    }

    static ResultActions expectSecurityHeaders(ResultActions result) throws Exception {
        return result
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"));
    }

}
