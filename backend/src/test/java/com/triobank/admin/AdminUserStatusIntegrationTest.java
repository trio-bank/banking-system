package com.triobank.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.triobank.AbstractIntegrationTest;
import com.triobank.TestDataFactory;
import com.triobank.TestDataFactory.RegisteredCustomer;
import com.triobank.auth.Role;
import com.triobank.auth.User;
import com.triobank.auth.UserRepository;
import com.triobank.auth.jwt.JwtService;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

class AdminUserStatusIntegrationTest extends AbstractIntegrationTest {

    private static final String REASON = "Suspicious activity reported by customer";

    @Autowired
    private UserRepository users;

    @Autowired
    private JwtService jwtService;

    private UUID adminId;
    private String adminBearer;
    private RegisteredCustomer anna;

    @BeforeEach
    void setUp() throws Exception {
        User admin = users.save(new User(TestDataFactory.uniqueEmail(), "not-used", Role.ADMIN));
        adminId = admin.getId();
        adminBearer = TestDataFactory.bearer(jwtService.issue(adminId, Role.ADMIN, null).value());
        anna = data.registerCustomer();
    }

    @Test
    void TC62_blockedUserCannotLogInAndTheirTokenStopsAtOnce() throws Exception {
        String annaBearer = TestDataFactory.bearer(data.loginAndGetToken(anna.email(), anna.password()));

        change("block", anna.userId(), reasonJson(REASON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(anna.userId().toString()))
                .andExpect(jsonPath("$.email").value(anna.email()))
                .andExpect(jsonPath("$.role").value("CUSTOMER"))
                .andExpect(jsonPath("$.status").value("BLOCKED"))
                .andExpect(jsonPath("$.statusReason").value(REASON))
                .andExpect(jsonPath("$.failedLoginAttempts").value(0))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andExpect(jsonPath("$.passwordHash").doesNotExist());

        data.login(anna.email(), anna.password())
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("USER_BLOCKED"));
        // no clock move: the block must not wait for the status cache to expire
        mockMvc.perform(get("/api/v1/me").header(HttpHeaders.AUTHORIZATION, annaBearer))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));

        assertThat(countRows("""
                SELECT count(*) FROM audit_events
                WHERE action = 'USER_BLOCKED' AND target_type = 'USER' AND target_id = ? AND actor_user_id = ?
                  AND actor_role = 'ADMIN' AND details ->> 'reason' = ? AND details ->> 'previousStatus' = 'ACTIVE'
                """, anna.userId(), adminId, REASON)).isEqualTo(1);
    }

    @Test
    void TC63_adminCannotBlockThemself() throws Exception {
        change("block", adminId, reasonJson(REASON))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("SELF_ACTION_FORBIDDEN"));

        assertThat(statusOf(adminId)).isEqualTo("ACTIVE");
    }

    @Test
    void TC64_unlockResetsFailedLoginsAndLoginWorksAgain() throws Exception {
        for (int i = 0; i < 5; i++) {
            data.login(anna.email(), TestDataFactory.WRONG_PASSWORD);
        }
        assertThat(statusOf(anna.userId())).isEqualTo("LOCKED");

        change("unlock", anna.userId(), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.failedLoginAttempts").value(0))
                .andExpect(jsonPath("$.lockedUntil").isEmpty());

        data.login(anna.email(), anna.password()).andExpect(status().isOk());
        assertThat(countRows("SELECT count(*) FROM audit_events WHERE action = 'USER_UNLOCKED' AND target_id = ?",
                anna.userId())).isEqualTo(1);
    }

    @Test
    void unblockedUserCanLogInAndUseTheApiAgain() throws Exception {
        String annaBearer = TestDataFactory.bearer(data.loginAndGetToken(anna.email(), anna.password()));
        change("block", anna.userId(), reasonJson(REASON)).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/me").header(HttpHeaders.AUTHORIZATION, annaBearer))
                .andExpect(status().isUnauthorized());

        change("unblock", anna.userId(), reasonJson("Checked with the customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.statusReason").value("Checked with the customer"));

        mockMvc.perform(get("/api/v1/me").header(HttpHeaders.AUTHORIZATION, annaBearer))
                .andExpect(status().isOk());
        data.login(anna.email(), anna.password()).andExpect(status().isOk());
    }

    @Test
    void unblockAndUnlockNeedNoBody() throws Exception {
        change("block", anna.userId(), reasonJson(REASON)).andExpect(status().isOk());

        change("unblock", anna.userId(), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.statusReason").isEmpty());
    }

    @Test
    void invalidTransitionsAreConflicts() throws Exception {
        change("unblock", anna.userId(), null)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));
        change("unlock", anna.userId(), null)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));

        change("block", anna.userId(), reasonJson(REASON)).andExpect(status().isOk());
        change("block", anna.userId(), reasonJson(REASON))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));
    }

    @Test
    void blockNeedsAReasonOf5To255Characters() throws Exception {
        for (String body : new String[] {"{}", reasonJson("   "), reasonJson("abcd"), reasonJson("x".repeat(256))}) {
            change("block", anna.userId(), body)
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.errors[0].field").value("reason"));
        }
        assertThat(statusOf(anna.userId())).isEqualTo("ACTIVE");
    }

    @Test
    void reasonIsTrimmed() throws Exception {
        change("block", anna.userId(), reasonJson("   " + REASON + "  "))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.statusReason").value(REASON));
    }

    @Test
    void unknownUserIsNotFound() throws Exception {
        change("block", UUID.randomUUID(), reasonJson(REASON))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void customerCannotChangeUsers() throws Exception {
        String annaBearer = TestDataFactory.bearer(data.loginAndGetToken(anna.email(), anna.password()));
        RegisteredCustomer other = data.registerCustomer();

        mockMvc.perform(post("/api/v1/admin/users/{id}/block", other.userId())
                        .header(HttpHeaders.AUTHORIZATION, annaBearer)
                        .contentType(MediaType.APPLICATION_JSON).content(reasonJson(REASON)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        assertThat(statusOf(other.userId())).isEqualTo("ACTIVE");
    }

    private ResultActions change(String action, UUID userId, String body) throws Exception {
        var request = post("/api/v1/admin/users/{id}/" + action, userId)
                .header(HttpHeaders.AUTHORIZATION, adminBearer);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mockMvc.perform(request);
    }

    private String statusOf(UUID userId) {
        return jdbc.queryForObject("SELECT status FROM users WHERE id = ?", String.class, userId);
    }

    private static String reasonJson(String reason) {
        return "{\"reason\": \"" + reason + "\"}";
    }

}
