package com.triobank.admin.dto;

import com.triobank.account.Account;
import com.triobank.auth.User;
import com.triobank.ledger.LedgerEntry;
import com.triobank.ledger.Transaction;
import java.util.Comparator;
import java.util.List;

public final class AdminTransactionMapper {

    private AdminTransactionMapper() {
    }

    /**
     * Must run inside a transaction, the accounts are lazy.
     *
     * @param initiator null for transactions made by scheduled jobs
     * @param entries   empty for search results
     */
    public static AdminTransactionDto toDto(Transaction transaction, User initiator, List<LedgerEntry> entries) {
        return new AdminTransactionDto(
                transaction.getId(),
                transaction.getReference(),
                transaction.getType(),
                transaction.getStatus(),
                transaction.getChannel(),
                transaction.getAmount(),
                transaction.getCurrency(),
                transaction.getTitle(),
                party(transaction.getSenderName(), transaction.getSourceAccount()),
                party(transaction.getRecipientName(), transaction.getTargetAccount()),
                initiator == null ? null
                        : new InitiatorDto(initiator.getId(), initiator.getEmail(), initiator.getRole()),
                entries.stream()
                        .sorted(Comparator.comparing(LedgerEntry::getDirection)) // debit first
                        .map(AdminTransactionMapper::entry)
                        .toList(),
                transaction.getCreatedAt(),
                transaction.getBookedAt());
    }

    private static AdminPartyDto party(String name, Account account) {
        return new AdminPartyDto(name, account.getIban(), false, account.getId(), account.getSystemCode());
    }

    private static LedgerEntryDto entry(LedgerEntry entry) {
        Account account = entry.getAccount();
        return new LedgerEntryDto(entry.getId(), account.getId(), account.getIban(), entry.getDirection(),
                entry.getAmount(), entry.getBalanceAfter());
    }

}
