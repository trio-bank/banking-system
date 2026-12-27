package com.triobank.admin.dto;

import com.triobank.account.SystemAccountCode;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;

/**
 * One side of a transaction as the admin sees it. Unlike for customers, the bank's own accounts have an IBAN here.
 *
 * @param ownAccount always false: an admin has no accounts
 * @param systemCode which of the bank's own accounts it is; null for a customer account
 */
public record AdminPartyDto(
        @Schema(example = "Anna Nowak") String name,
        @Schema(example = "PL45999000121000000000000001") String iban,
        boolean ownAccount,
        UUID accountId,
        @Schema(nullable = true) SystemAccountCode systemCode) {
}
