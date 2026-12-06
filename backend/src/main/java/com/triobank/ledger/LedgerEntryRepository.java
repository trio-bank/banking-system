package com.triobank.ledger;

import com.triobank.ledger.transaction.EntryDirection;
import com.triobank.ledger.transaction.TransactionType;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface LedgerEntryRepository extends JpaRepository<LedgerEntry, UUID> {

    List<LedgerEntry> findByTransactionId(UUID transactionId);

    /**
     * Entries of one account, newest first, with the transaction and both of its accounts loaded,
     * so one page is a single select. Entries written at the same moment are ordered by id,
     * so the pages don't overlap. Pass a pageable without sorting: the order is fixed here.
     * <p>
     * All filters are always set (wide bounds and full sets when the customer gave none), so the
     * created_at range is always in the query and the account index can be used.
     *
     * @param from inclusive
     * @param to   exclusive
     */
    @Query(value = """
            select e from LedgerEntry e
            join fetch e.transaction t
            join fetch t.sourceAccount
            join fetch t.targetAccount
            where e.account.id = :accountId
            and e.createdAt >= :from and e.createdAt < :to
            and e.direction in :directions and t.type in :types
            order by e.createdAt desc, e.id desc""",
            countQuery = """
            select count(e) from LedgerEntry e
            join e.transaction t
            where e.account.id = :accountId
            and e.createdAt >= :from and e.createdAt < :to
            and e.direction in :directions and t.type in :types""")
    Page<LedgerEntry> findHistoryOfAccount(@Param("accountId") UUID accountId,
                                           @Param("from") Instant from,
                                           @Param("to") Instant to,
                                           @Param("directions") Collection<EntryDirection> directions,
                                           @Param("types") Collection<TransactionType> types,
                                           Pageable pageable);

}
