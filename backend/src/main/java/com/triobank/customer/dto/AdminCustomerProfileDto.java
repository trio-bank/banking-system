package com.triobank.customer.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * The customer's personal data as the admin sees it: the customer's own view plus the full PESEL.
 */
public record AdminCustomerProfileDto(
        UUID id,
        @Schema(example = "10000001") String customerNumber,
        @Schema(example = "Anna") String firstName,
        @Schema(example = "Nowak") String lastName,
        @Schema(example = "90051412343") String pesel,
        @Schema(example = "*******2343") String peselMasked,
        LocalDate dateOfBirth,
        @Schema(example = "anna.nowak@example.com") String email,
        @Schema(example = "+48501234567") String phoneNumber,
        AddressDto address,
        Instant createdAt) {

    // the full PESEL must not end up in logs through a toString() call
    @Override
    public String toString() {
        return "AdminCustomerProfileDto[id=" + id + ", customerNumber=" + customerNumber + "]";
    }

}
