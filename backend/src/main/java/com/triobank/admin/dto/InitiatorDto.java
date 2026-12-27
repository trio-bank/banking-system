package com.triobank.admin.dto;

import com.triobank.auth.Role;
import java.util.UUID;

/**
 * The user who started a transaction.
 */
public record InitiatorDto(UUID userId, String email, Role role) {
}
