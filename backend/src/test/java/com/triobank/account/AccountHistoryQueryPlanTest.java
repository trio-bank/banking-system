package com.triobank.account;

import static org.assertj.core.api.Assertions.assertThat;

import com.triobank.AbstractIntegrationTest;
import com.triobank.TestDataFactory.RegisteredCustomer;
import com.triobank.ledger.transaction.TransactionType;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.ConnectionCallback;

/**
 * Query plans of the account history on a ledger of realistic size: 10 000 entries on one account and
 * about 100 000 in the whole table. The SQL is the one Hibernate generates for a page and for its count.
 * <p>
 * Each query is run twice: with a plan made for the given values, and with a generic plan, which is what
 * PostgreSQL may switch to after a prepared statement has been run a few times.
 * <p>
 * Everything happens in one database transaction that is rolled back, so the rows never reach the
 * database shared with the other tests. The plans are written to the log.
 */
class AccountHistoryQueryPlanTest extends AbstractIntegrationTest {

    private static final Logger log = LoggerFactory.getLogger(AccountHistoryQueryPlanTest.class);

    private static final String INDEX = "idx_ledger_entries_account_created_at";
    private static final String FULL_LEDGER_SCAN = "Seq Scan on ledger_entries";
    private static final String NO_LOWER_BOUND = "1970-01-01T00:00:00Z";
    private static final String NO_UPPER_BOUND = "9999-12-31T00:00:00Z";
    private static final List<String> BOTH_DIRECTIONS = List.of("DEBIT", "CREDIT");
    private static final List<String> ALL_TYPES = Arrays.stream(TransactionType.values()).map(Enum::name).toList();

    private static final String SELECT_LIST = """
            le1_0.id,le1_0.account_id,le1_0.amount,le1_0.balance_after,le1_0.created_at,le1_0.direction,
            le1_0.transaction_id,t1_0.id,t1_0.amount,t1_0.booked_at,t1_0.channel,t1_0.created_at,t1_0.currency,
            t1_0.idempotency_key,t1_0.initiated_by_user_id,t1_0.recipient_name,t1_0.reference,t1_0.request_hash,
            t1_0.sender_name,t1_0.source_account_id,sa1_0.id,sa1_0.accrued_interest,sa1_0.balance,sa1_0.category,
            sa1_0.created_at,sa1_0.currency,sa1_0.customer_id,sa1_0.iban,sa1_0.last_accrual_date,sa1_0.name,
            sa1_0.opened_at,sa1_0.product_id,sa1_0.status,sa1_0.status_reason,sa1_0.system_code,sa1_0.updated_at,
            sa1_0.version,t1_0.status,t1_0.target_account_id,ta1_0.id,ta1_0.accrued_interest,ta1_0.balance,
            ta1_0.category,ta1_0.created_at,ta1_0.currency,ta1_0.customer_id,ta1_0.iban,ta1_0.last_accrual_date,
            ta1_0.name,ta1_0.opened_at,ta1_0.product_id,ta1_0.status,ta1_0.status_reason,ta1_0.system_code,
            ta1_0.updated_at,ta1_0.version,t1_0.title,t1_0.type""";

    /**
     * One history request: the filters as the service passes them to the repository.
     *
     * @param accountIndexRequired false when another index is a fair way in: for a type that only a few
     *                             transactions have, PostgreSQL may start from the transactions' type index
     */
    private record Case(String name, String from, String to, List<String> directions, List<String> types,
                        int offset, boolean accountIndexRequired) {
    }

    @Test
    void historyUsesTheAccountIndexOnALargeLedger() throws Exception {
        UUID account = accountOf(data.registerCustomer());
        UUID other1 = accountOf(data.registerCustomer());
        UUID other2 = accountOf(data.registerCustomer());
        UUID bankCash = jdbc.queryForObject("SELECT id FROM accounts WHERE system_code = 'BANK_CASH'", UUID.class);

        List<Case> cases = List.of(
                new Case("no filters, first page", NO_LOWER_BOUND, NO_UPPER_BOUND,
                        BOTH_DIRECTIONS, ALL_TYPES, 0, true),
                new Case("one month", "2026-05-31T22:00:00Z", "2026-06-30T22:00:00Z",
                        BOTH_DIRECTIONS, ALL_TYPES, 0, true),
                new Case("outgoing only", NO_LOWER_BOUND, NO_UPPER_BOUND, List.of("DEBIT"), ALL_TYPES, 0, true),
                new Case("rare type (INTEREST, 10 of 10 000)", NO_LOWER_BOUND, NO_UPPER_BOUND,
                        BOTH_DIRECTIONS, List.of("INTEREST"), 0, false),
                new Case("all filters", "2026-05-31T22:00:00Z", "2026-06-30T22:00:00Z", List.of("DEBIT"),
                        List.of("INTERNAL_TRANSFER", "CASH_WITHDRAWAL"), 0, true),
                new Case("no filters, page 250", NO_LOWER_BOUND, NO_UPPER_BOUND,
                        BOTH_DIRECTIONS, ALL_TYPES, 5000, true));

        List<String> failures = jdbc.execute((ConnectionCallback<List<String>>) connection -> {
            boolean autoCommit = connection.getAutoCommit();
            connection.setAutoCommit(false);
            try (Statement statement = connection.createStatement()) {
                seed(statement, account, bankCash, other1, other2);
                List<String> problems = new ArrayList<>();
                for (Case c : cases) {
                    for (String mode : List.of("force_custom_plan", "force_generic_plan")) {
                        String page = explain(statement, mode, pageSql(c), params(account, c));
                        log.info("History page, {}, {}:\n{}", c.name(), mode, page);
                        if (page.contains(FULL_LEDGER_SCAN) || (c.accountIndexRequired() && !page.contains(INDEX))) {
                            problems.add("page / " + c.name() + " / " + mode);
                        }
                        if (c.offset() == 0) {
                            String count = explain(statement, mode, countSql(c), params(account, c));
                            log.info("History count, {}, {}:\n{}", c.name(), mode, count);
                            if (count.contains(FULL_LEDGER_SCAN)) {
                                problems.add("count / " + c.name() + " / " + mode);
                            }
                        }
                    }
                }
                return problems;
            } finally {
                connection.rollback();
                connection.setAutoCommit(autoCommit);
            }
        });

        assertThat(failures).as("queries that read the whole ledger or skip the account index").isEmpty();
    }

    // ------------------------------------------------------------------ data

    /**
     * 10 000 transactions between the account and the bank's cash account (so 10 000 entries on the
     * account), one every 50 minutes through 2026, mixed directions and types, INTEREST only 10 times.
     * Plus 40 000 transactions between two other accounts. Balances are not kept right: the rows are
     * rolled back and only the plans matter here.
     */
    private static void seed(Statement statement, UUID account, UUID bankCash, UUID other1, UUID other2)
            throws SQLException {
        statement.execute("""
                INSERT INTO transactions (id, reference, type, status, channel, amount, currency,
                    source_account_id, target_account_id, sender_name, recipient_name, title, created_at, booked_at)
                SELECT gen_random_uuid(), 'PERF' || lpad(g::text, 20, '0'),
                    CASE WHEN g %% 1000 = 0 THEN 'INTEREST'
                         WHEN g %% 3 = 0 THEN 'CASH_DEPOSIT'
                         WHEN g %% 3 = 1 THEN 'CASH_WITHDRAWAL'
                         ELSE 'INTERNAL_TRANSFER' END,
                    'COMPLETED', 'WEB', 10.00, 'PLN',
                    CASE WHEN g %% 2 = 0 THEN '%1$s'::uuid ELSE '%2$s'::uuid END,
                    CASE WHEN g %% 2 = 0 THEN '%2$s'::uuid ELSE '%1$s'::uuid END,
                    'Sender', 'Recipient', 'Title',
                    timestamptz '2026-01-01 00:00:00+00' + g * interval '50 minutes',
                    timestamptz '2026-01-01 00:00:00+00' + g * interval '50 minutes'
                FROM generate_series(1, 10000) g""".formatted(account, bankCash));
        statement.execute("""
                INSERT INTO transactions (id, reference, type, status, channel, amount, currency,
                    source_account_id, target_account_id, sender_name, recipient_name, title, created_at, booked_at)
                SELECT gen_random_uuid(), 'PERX' || lpad(g::text, 20, '0'), 'INTERNAL_TRANSFER',
                    'COMPLETED', 'WEB', 10.00, 'PLN',
                    CASE WHEN g %% 2 = 0 THEN '%1$s'::uuid ELSE '%2$s'::uuid END,
                    CASE WHEN g %% 2 = 0 THEN '%2$s'::uuid ELSE '%1$s'::uuid END,
                    'Sender', 'Recipient', 'Title',
                    timestamptz '2026-01-01 00:00:00+00' + g * interval '13 minutes',
                    timestamptz '2026-01-01 00:00:00+00' + g * interval '13 minutes'
                FROM generate_series(1, 40000) g""".formatted(other1, other2));
        statement.execute("""
                INSERT INTO ledger_entries
                    (id, transaction_id, account_id, direction, amount, balance_after, created_at)
                SELECT gen_random_uuid(), id, source_account_id, 'DEBIT', amount, 0, created_at
                FROM transactions WHERE reference LIKE 'PER%'
                UNION ALL
                SELECT gen_random_uuid(), id, target_account_id, 'CREDIT', amount, 0, created_at
                FROM transactions WHERE reference LIKE 'PER%'""");
        statement.execute("ANALYZE transactions");
        statement.execute("ANALYZE ledger_entries");
        statement.execute("ANALYZE accounts");
    }

    // --------------------------------------------------------------- queries

    private static String pageSql(Case c) {
        String paging = c.offset() == 0
                ? "fetch first 20 rows only"
                : "offset " + c.offset() + " rows fetch first 20 rows only";
        return "select " + SELECT_LIST + """
                 from ledger_entries le1_0
                 join transactions t1_0 on t1_0.id=le1_0.transaction_id
                 join accounts sa1_0 on sa1_0.id=t1_0.source_account_id
                 join accounts ta1_0 on ta1_0.id=t1_0.target_account_id
                """ + where(c) + " order by le1_0.created_at desc,le1_0.id desc " + paging;
    }

    private static String countSql(Case c) {
        return """
                select count(le1_0.id) from ledger_entries le1_0
                 join transactions t1_0 on t1_0.id=le1_0.transaction_id
                """ + where(c);
    }

    /** Same shape as Hibernate's: one parameter per value of each IN list. */
    private static String where(Case c) {
        int next = 4;
        String directions = placeholders(next, c.directions().size());
        next += c.directions().size();
        String types = placeholders(next, c.types().size());
        return " where le1_0.account_id=$1 and le1_0.created_at>=$2 and le1_0.created_at<$3"
                + " and le1_0.direction in (" + directions + ") and t1_0.type in (" + types + ")";
    }

    private static String placeholders(int first, int count) {
        List<String> list = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            list.add("$" + (first + i));
        }
        return String.join(",", list);
    }

    private static List<String> params(UUID account, Case c) {
        List<String> values = new ArrayList<>();
        values.add("'" + account + "'::uuid");
        values.add("'" + c.from() + "'::timestamptz");
        values.add("'" + c.to() + "'::timestamptz");
        c.directions().forEach(d -> values.add("'" + d + "'::varchar"));
        c.types().forEach(t -> values.add("'" + t + "'::varchar"));
        return values;
    }

    /**
     * Runs the query as a prepared statement, the way the JDBC driver does it, and returns its plan.
     */
    private static String explain(Statement statement, String planCacheMode, String sql, List<String> params)
            throws SQLException {
        statement.execute("SET LOCAL plan_cache_mode = " + planCacheMode);
        statement.execute("PREPARE history_query AS " + sql);
        try (ResultSet rows = statement.executeQuery("EXPLAIN (ANALYZE, BUFFERS) EXECUTE history_query("
                + String.join(",", params) + ")")) {
            List<String> lines = new ArrayList<>();
            while (rows.next()) {
                lines.add(rows.getString(1));
            }
            return lines.stream().collect(Collectors.joining("\n"));
        } finally {
            statement.execute("DEALLOCATE history_query");
        }
    }

    private UUID accountOf(RegisteredCustomer customer) {
        return jdbc.queryForObject("SELECT id FROM accounts WHERE iban = ?", UUID.class, customer.iban());
    }

}
