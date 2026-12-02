package com.triobank.auth.dto;

import com.triobank.auth.Role;
import com.triobank.auth.UserStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.UUID;

/**
 * A user as the admin sees them, with the login and blocking details a customer does not see.
 *
 * @param statusReason why the user was last blocked or unblocked
 * @param lockedUntil  end of the lock after failed logins, if any
 */
public record AdminUserDto(
        UUID id,
        @Schema(example = "anna.nowak@example.com") String email,
        Role role,
        UserStatus status,
        @Schema(nullable = true, example = "Suspicious activity reported by customer") String statusReason,
        int failedLoginAttempts,
        @Schema(nullable = true) Instant lockedUntil,
        @Schema(nullable = true) Instant lastLoginAt,
        Instant createdAt) {
}
