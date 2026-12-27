package com.triobank.ledger.dto;

import com.triobank.ledger.transaction.Channel;
import com.triobank.ledger.transaction.TransactionStatus;
import com.triobank.ledger.transaction.TransactionType;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

/**
 * Filters for browsing all transactions of the bank. Every field is optional.
 *
 * @param from      first day to show, inclusive, in the bank's time zone
 * @param to        last day to show, inclusive, in the bank's time zone
 * @param types     only these transaction types; all when null or empty
 * @param accountId only transactions where this account is the sender or the recipient
 * @param reference exact transaction reference
 */
public record TransactionFilter(LocalDate from, LocalDate to, Set<TransactionType> types, TransactionStatus status,
                                Channel channel, UUID accountId, String reference) {

    public TransactionFilter {
        types = types == null ? Set.of() : Set.copyOf(types);
    }

}
