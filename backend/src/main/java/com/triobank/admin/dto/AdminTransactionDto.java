package com.triobank.admin.dto;

import com.triobank.common.money.Money;
import com.triobank.ledger.transaction.Channel;
import com.triobank.ledger.transaction.TransactionStatus;
import com.triobank.ledger.transaction.TransactionType;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A transaction as the admin sees it.
 *
 * @param initiatedBy null for transactions made by scheduled jobs
 * @param entries     the debit and then the credit; empty in search results
 */
public record AdminTransactionDto(
        UUID id,
        @Schema(example = "TB202610240000000123") String reference,
        TransactionType type,
        TransactionStatus status,
        Channel channel,
        @Schema(type = "string", example = "200.00") @Money BigDecimal amount,
        @Schema(example = "PLN") String currency,
        @Schema(example = "ATM cash deposit") String title,
        AdminPartyDto sender,
        AdminPartyDto recipient,
        @Schema(nullable = true) InitiatorDto initiatedBy,
        List<LedgerEntryDto> entries,
        Instant createdAt,
        @Schema(nullable = true) Instant bookedAt) {
}
