package com.triobank.admin.dto;

import com.triobank.auth.UserStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.UUID;

/**
 * One row of the admin customer search.
 *
 * @param accountsCount all the customer's accounts, blocked ones too
 */
public record AdminCustomerSummaryDto(
        UUID customerId,
        UUID userId,
        @Schema(example = "10000001") String customerNumber,
        @Schema(example = "Anna") String firstName,
        @Schema(example = "Nowak") String lastName,
        @Schema(example = "anna.nowak@example.com") String email,
        UserStatus userStatus,
        long accountsCount,
        Instant createdAt) {
}
