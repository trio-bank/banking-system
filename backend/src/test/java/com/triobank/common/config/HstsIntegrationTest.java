package com.triobank.common.config;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;

import com.triobank.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** The demo profile turns HSTS on; the property is set directly so the demo seed data isn't needed here. */
@TestPropertySource(properties = "security.headers.hsts=true")
class HstsIntegrationTest extends AbstractIntegrationTest {

    @Test
    void hstsIsSentEvenWhenTheRequestLooksLikePlainHttp() throws Exception {
        // behind the demo proxy the app sees HTTP, so the header must not depend on request.isSecure()
        SecurityHeadersIntegrationTest.expectSecurityHeaders(mockMvc.perform(get("/api/v1/me").secure(false)))
                .andExpect(header().string("Strict-Transport-Security", "max-age=31536000"));
    }

}
