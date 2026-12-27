package com.triobank.ledger;

import com.triobank.ledger.dto.TransactionFilter;
import jakarta.persistence.criteria.Predicate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.springframework.data.jpa.domain.Specification;

/**
 * Turns the filters of the transaction search into a query condition.
 */
final class TransactionSpecifications {

    private TransactionSpecifications() {
    }

    /**
     * Only the filters that are set become part of the SQL, so the database can use the index that fits them.
     *
     * @param zone time zone the days of the filter are in
     */
    static Specification<Transaction> matching(TransactionFilter filter, ZoneId zone) {
        return (transaction, query, cb) -> {
            List<Predicate> conditions = new ArrayList<>();
            if (filter.from() != null) {
                conditions.add(cb.greaterThanOrEqualTo(transaction.get("createdAt"),
                        filter.from().atStartOfDay(zone).toInstant()));
            }
            if (filter.to() != null) {
                conditions.add(cb.lessThan(transaction.get("createdAt"),
                        filter.to().plusDays(1).atStartOfDay(zone).toInstant()));
            }
            if (!filter.types().isEmpty()) {
                conditions.add(transaction.get("type").in(filter.types()));
            }
            if (filter.status() != null) {
                conditions.add(cb.equal(transaction.get("status"), filter.status()));
            }
            if (filter.channel() != null) {
                conditions.add(cb.equal(transaction.get("channel"), filter.channel()));
            }
            if (filter.accountId() != null) {
                conditions.add(cb.or(
                        cb.equal(transaction.get("sourceAccount").get("id"), filter.accountId()),
                        cb.equal(transaction.get("targetAccount").get("id"), filter.accountId())));
            }
            if (filter.reference() != null) {
                conditions.add(cb.equal(transaction.get("reference"), filter.reference()));
            }
            return cb.and(conditions.toArray(Predicate[]::new));
        };
    }

}
