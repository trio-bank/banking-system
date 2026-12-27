package com.triobank.ledger;

import com.triobank.common.config.BankProperties;
import com.triobank.common.web.PageResponse;
import com.triobank.ledger.dto.AccountHistoryItemDto;
import com.triobank.ledger.dto.AccountHistoryMapper;
import com.triobank.ledger.dto.HistoryFilter;
import com.triobank.ledger.dto.TransactionFilter;
import com.triobank.ledger.transaction.EntryDirection;
import com.triobank.ledger.transaction.TransactionType;
import java.time.Instant;
import java.time.ZoneId;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Reads from the ledger. Kept apart from {@link LedgerService}, which needs the account module,
 * so that the account module can use this one without a circular dependency.
 */
@Service
public class LedgerQueryService {

    // used when the customer gave no date; wide enough for any entry, small enough for PostgreSQL
    private static final Instant NO_LOWER_BOUND = Instant.parse("1970-01-01T00:00:00Z");
    private static final Instant NO_UPPER_BOUND = Instant.parse("9999-12-31T00:00:00Z");

    // the id keeps the order stable for transactions made at the same moment, so pages don't overlap
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Direction.DESC, "createdAt", "id");

    private final LedgerEntryRepository entries;
    private final TransactionRepository transactions;
    private final BankProperties bankProperties;

    public LedgerQueryService(LedgerEntryRepository entries, TransactionRepository transactions,
                              BankProperties bankProperties) {
        this.entries = entries;
        this.transactions = transactions;
        this.bankProperties = bankProperties;
    }

    /**
     * History of one account, newest first. Does not check who owns the account or whether the dates
     * are in order; the caller does that. Days are taken in the bank's time zone.
     */
    @Transactional(readOnly = true)
    public PageResponse<AccountHistoryItemDto> getAccountHistory(UUID accountId, HistoryFilter filter,
                                                                 int page, int size) {
        ZoneId zone = bankProperties.timeZone();
        Instant from = filter.from() == null ? NO_LOWER_BOUND : filter.from().atStartOfDay(zone).toInstant();
        Instant to = filter.to() == null ? NO_UPPER_BOUND : filter.to().plusDays(1).atStartOfDay(zone).toInstant();
        Set<EntryDirection> directions = filter.direction() == null
                ? EnumSet.allOf(EntryDirection.class)
                : EnumSet.of(filter.direction().toEntryDirection());
        Set<TransactionType> types = filter.types().isEmpty()
                ? EnumSet.allOf(TransactionType.class)
                : EnumSet.copyOf(filter.types());
        return PageResponse.from(
                entries.findHistoryOfAccount(accountId, from, to, directions, types, PageRequest.of(page, size)),
                AccountHistoryMapper::toDto);
    }

    /**
     * A transaction the customer is a side of, with both accounts loaded. Empty when it doesn't exist
     * or belongs to other customers only.
     */
    @Transactional(readOnly = true)
    public Optional<Transaction> findOfCustomer(UUID transactionId, UUID customerId) {
        return transactions.findOfCustomer(transactionId, customerId);
    }

    /**
     * Transactions of the whole bank that match the filter, newest first, with both accounts loaded.
     * Does not check whether the dates are in order; the caller does that.
     */
    @Transactional(readOnly = true)
    public Page<Transaction> searchTransactions(TransactionFilter filter, int page, int size) {
        return transactions.findAll(TransactionSpecifications.matching(filter, bankProperties.timeZone()),
                PageRequest.of(page, size, NEWEST_FIRST));
    }

    /**
     * Any transaction, with both accounts loaded. For admins only: does not check whose it is.
     */
    @Transactional(readOnly = true)
    public Optional<Transaction> findTransaction(UUID transactionId) {
        return transactions.findWithAccountsById(transactionId);
    }

    /** The debit and the credit entry of a transaction, in no particular order. */
    @Transactional(readOnly = true)
    public List<LedgerEntry> getEntries(UUID transactionId) {
        return entries.findByTransactionId(transactionId);
    }

    /**
     * Transaction the user already sent with this idempotency key, if any.
     */
    @Transactional(readOnly = true)
    public Optional<Transaction> findByIdempotencyKey(UUID userId, String idempotencyKey) {
        return transactions.findByInitiatedByUserIdAndIdempotencyKey(userId, idempotencyKey);
    }

}
