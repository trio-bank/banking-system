package com.triobank.auth;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.triobank.AbstractIntegrationTest;
import com.triobank.TestDataFactory;
import com.triobank.TestDataFactory.RegisteredCustomer;
import com.triobank.auth.jwt.JwtService;
import java.sql.Timestamp;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** A token stays signed and unexpired after a block, but its user must not get through any more. */
class UserStatusCheckIntegrationTest extends AbstractIntegrationTest {

    private static final String ME = "/api/v1/me";
    private static final Duration PAST_TTL = Duration.ofSeconds(31);

    @Autowired
    private UserStatusCache statuses;

    @Autowired
    private JwtService jwtService;

    private RegisteredCustomer anna;
    private String annaBearer;

    @BeforeEach
    void loginAnna() throws Exception {
        anna = data.registerCustomer();
        annaBearer = TestDataFactory.bearer(data.loginAndGetToken(anna.email(), anna.password()));
        me(annaBearer).andExpect(status().isOk());
    }

    @Test
    void TC43_blockedUsersTokenGets401WithinTheTtl() throws Exception {
        setStatus(anna.userId(), "BLOCKED");
        clock.advance(PAST_TTL);

        me(annaBearer)
                .andExpect(status().isUnauthorized())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(header().string(HttpHeaders.WWW_AUTHENTICATE, "Bearer"))
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"))
                .andExpect(jsonPath("$.instance").value(ME));
    }

    @Test
    void blockIsSeenAtOnceAfterEvict() throws Exception {
        setStatus(anna.userId(), "BLOCKED");
        statuses.evict(anna.userId());

        me(annaBearer).andExpect(status().isUnauthorized());
    }

    @Test
    void unblockedUserGetsInAgainAfterEvict() throws Exception {
        setStatus(anna.userId(), "BLOCKED");
        statuses.evict(anna.userId());
        me(annaBearer).andExpect(status().isUnauthorized());

        setStatus(anna.userId(), "ACTIVE");
        statuses.evict(anna.userId());

        me(annaBearer).andExpect(status().isOk());
    }

    @Test
    void unblockedUserGetsInAgainAfterTheTtl() throws Exception {
        setStatus(anna.userId(), "BLOCKED");
        clock.advance(PAST_TTL);
        me(annaBearer).andExpect(status().isUnauthorized());

        setStatus(anna.userId(), "ACTIVE");
        clock.advance(PAST_TTL);

        me(annaBearer).andExpect(status().isOk());
    }

    @Test
    void lockedUserKeepsUsingAnExistingToken() throws Exception {
        jdbc.update("UPDATE users SET status = 'LOCKED', locked_until = ? WHERE id = ?",
                Timestamp.from(clock.instant().plus(Duration.ofMinutes(15))), anna.userId());
        statuses.evict(anna.userId());

        me(annaBearer).andExpect(status().isOk());
    }

    @Test
    void tokenOfUnknownUserGets401() throws Exception {
        String token = jwtService.issue(UUID.randomUUID(), Role.ADMIN, null).value();

        me(TestDataFactory.bearer(token))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    private ResultActions me(String bearer) throws Exception {
        return mockMvc.perform(get(ME).header(HttpHeaders.AUTHORIZATION, bearer));
    }

    private void setStatus(UUID userId, String status) {
        jdbc.update("UPDATE users SET status = ? WHERE id = ?", status, userId);
    }

}
