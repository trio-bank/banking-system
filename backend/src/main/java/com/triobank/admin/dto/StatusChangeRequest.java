package com.triobank.admin.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Size;

/**
 * Why an admin blocks or unblocks something. Required for a block, optional otherwise.
 *
 * @param reason trimmed here, before validation; blank becomes null
 */
public record StatusChangeRequest(
        @Schema(nullable = true, example = "Suspicious activity reported by customer", minLength = 5, maxLength = 255)
        @Size(min = 5, max = 255) String reason) {

    public StatusChangeRequest {
        reason = reason == null || reason.isBlank() ? null : reason.trim();
    }

}
