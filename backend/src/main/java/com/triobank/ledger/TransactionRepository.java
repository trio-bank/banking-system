package com.triobank.ledger;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface TransactionRepository extends JpaRepository<Transaction, UUID> {

    Optional<Transaction> findByInitiatedByUserIdAndIdempotencyKey(UUID initiatedByUserId, String idempotencyKey);

    /**
     * The transaction if one of its two accounts belongs to the customer. Bank accounts have no customer,
     * so they never match. Both accounts are fetched in the same query.
     */
    @Query("""
            select t from Transaction t
            join fetch t.sourceAccount s
            join fetch t.targetAccount g
            where t.id = :id and (s.customer.id = :customerId or g.customer.id = :customerId)""")
    Optional<Transaction> findOfCustomer(@Param("id") UUID id, @Param("customerId") UUID customerId);

    /** Next running number for a transaction reference. */
    @Query(value = "SELECT nextval('transaction_reference_seq')", nativeQuery = true)
    long nextReferenceNumber();

}
