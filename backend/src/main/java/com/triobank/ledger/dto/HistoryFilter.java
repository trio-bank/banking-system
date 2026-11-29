package com.triobank.ledger.dto;

import com.triobank.ledger.transaction.TransactionType;
import java.time.LocalDate;
import java.util.Set;

/**
 * Filters of an account history as the customer gives them. Every field is optional.
 *
 * @param from      first day to show, inclusive, in the bank's time zone
 * @param to        last day to show, inclusive, in the bank's time zone
 * @param direction only incoming or only outgoing; both when null
 * @param types     only these transaction types; all when null or empty
 */
public record HistoryFilter(LocalDate from, LocalDate to, Direction direction, Set<TransactionType> types) {

    public static final HistoryFilter NONE = new HistoryFilter(null, null, null, null);

    public HistoryFilter {
        types = types == null ? Set.of() : Set.copyOf(types);
    }

    public boolean hasReversedDates() {
        return from != null && to != null && from.isAfter(to);
    }

}
