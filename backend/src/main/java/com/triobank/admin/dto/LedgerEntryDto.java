package com.triobank.admin.dto;

import com.triobank.common.money.Money;
import com.triobank.ledger.transaction.EntryDirection;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.util.UUID;

/**
 * One of the two ledger entries of a transaction.
 */
public record LedgerEntryDto(
        UUID id,
        UUID accountId,
        @Schema(example = "PL45999000121000000000000001") String iban,
        EntryDirection direction,
        @Schema(type = "string", example = "200.00") @Money BigDecimal amount,
        @Schema(type = "string", example = "1200.00") @Money BigDecimal balanceAfter) {
}
