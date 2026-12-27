package com.triobank.admin.dto;

import com.triobank.common.iban.IbanValidator;
import com.triobank.ledger.transaction.Channel;
import com.triobank.ledger.transaction.TransactionStatus;
import com.triobank.ledger.transaction.TransactionType;
import java.time.LocalDate;
import java.util.Locale;
import java.util.Set;

/**
 * What the admin searches transactions by. Every field is optional. Spaces and letter case in the IBAN
 * and the reference don't matter; a blank one counts as left out.
 */
public record TransactionSearchRequest(LocalDate from, LocalDate to, Set<TransactionType> types,
                                       TransactionStatus status, Channel channel, String iban, String reference) {

    public TransactionSearchRequest {
        iban = iban == null || iban.isBlank() ? null : IbanValidator.normalize(iban);
        reference = reference == null || reference.isBlank() ? null : reference.trim().toUpperCase(Locale.ROOT);
    }

    public boolean hasReversedDates() {
        return from != null && to != null && from.isAfter(to);
    }

}
