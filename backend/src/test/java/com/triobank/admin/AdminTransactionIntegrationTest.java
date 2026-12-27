package com.triobank.admin;

import static com.triobank.BankApi.SAVINGS;
import static com.triobank.BankApi.assertProblem;
import static com.triobank.BankApi.body;
import static com.triobank.BankApi.idOf;
import static com.triobank.BankApi.newKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.triobank.ApiTestBase;
import com.triobank.BankApi.Customer;
import com.triobank.TestDataFactory;
import com.triobank.account.AccountService;
import com.triobank.account.SystemAccountCode;
import com.triobank.admin.dto.TransactionSearchRequest;
import com.triobank.ledger.LedgerService;
import com.triobank.ledger.PostingCommand;
import com.triobank.ledger.transaction.Channel;
import com.triobank.ledger.transaction.TransactionType;
import jakarta.persistence.EntityManagerFactory;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.ResultActions;

/** The database is shared with other tests, so searches are narrowed down to this test's own accounts. */
class AdminTransactionIntegrationTest extends ApiTestBase {

    private static final String PATH = "/api/v1/admin/transactions";
    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");

    @Autowired
    private AdminTransactionService service;

    @Autowired
    private LedgerService ledgerService;

    @Autowired
    private AccountService accountService;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    private String adminBearer;
    private Customer anna;
    private Customer jan;
    private UUID depositId;
    private UUID transferId;

    @BeforeEach
    void setUp() throws Exception {
        adminBearer = newAdminBearer();
        anna = api.newCustomer();
        jan = api.newCustomer();
        depositId = idOf(api.deposit(anna.token(), anna.personalAccountId(), "200.00", newKey())
                .andExpect(status().isCreated()));
        clock.advance(Duration.ofSeconds(1));
        transferId = idOf(api.transfer(anna.token(), anna.personalAccountId(), jan.iban(), "Jan Kowalski", "Rent",
                "25.00", newKey()).andExpect(status().isCreated()));
    }

    @Test
    @Tag("TC-67")
    void TC67_detailsShowBothEntriesAndWhoStartedIt() throws Exception {
        details(transferId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(transferId.toString()))
                .andExpect(jsonPath("$.type").value("INTERNAL_TRANSFER"))
                .andExpect(jsonPath("$.status").value("COMPLETED"))
                .andExpect(jsonPath("$.channel").value("WEB"))
                .andExpect(jsonPath("$.amount").value("25.00"))
                .andExpect(jsonPath("$.title").value("Rent"))
                .andExpect(jsonPath("$.sender.iban").value(anna.iban()))
                .andExpect(jsonPath("$.sender.accountId").value(anna.personalAccountId().toString()))
                .andExpect(jsonPath("$.sender.ownAccount").value(false))
                .andExpect(jsonPath("$.sender.systemCode").isEmpty())
                .andExpect(jsonPath("$.recipient.name").value("Jan Kowalski"))
                .andExpect(jsonPath("$.recipient.iban").value(jan.iban()))
                .andExpect(jsonPath("$.initiatedBy.userId").value(anna.userId().toString()))
                .andExpect(jsonPath("$.initiatedBy.email").value(anna.email()))
                .andExpect(jsonPath("$.initiatedBy.role").value("CUSTOMER"))
                .andExpect(jsonPath("$.entries", hasSize(2)))
                .andExpect(jsonPath("$.entries[0].direction").value("DEBIT"))
                .andExpect(jsonPath("$.entries[0].iban").value(anna.iban()))
                .andExpect(jsonPath("$.entries[0].amount").value("25.00"))
                .andExpect(jsonPath("$.entries[0].balanceAfter").value("175.00"))
                .andExpect(jsonPath("$.entries[1].direction").value("CREDIT"))
                .andExpect(jsonPath("$.entries[1].accountId").value(jan.personalAccountId().toString()))
                .andExpect(jsonPath("$.entries[1].balanceAfter").value("25.00"));
    }

    @Test
    void bankAccountsAreShownWithTheirCodeAndIban() throws Exception {
        details(depositId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sender.name").value("Trio Bank"))
                .andExpect(jsonPath("$.sender.systemCode").value("BANK_CASH"))
                .andExpect(jsonPath("$.sender.iban").isNotEmpty())
                .andExpect(jsonPath("$.recipient.systemCode").isEmpty());
    }

    @Test
    void transactionOfAJobHasNoInitiator() throws Exception {
        UUID interestId = postInterest();

        details(interestId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.channel").value("SYSTEM"))
                .andExpect(jsonPath("$.initiatedBy").isEmpty())
                .andExpect(jsonPath("$.entries", hasSize(2)));
        assertThat(idsFor("iban", anna.iban(), "channel", "SYSTEM")).containsExactly(interestId);
    }

    @Test
    void searchByIbanFindsBothSidesNewestFirstWithoutEntries() throws Exception {
        assertThat(idsFor("iban", anna.iban())).containsExactly(transferId, depositId);
        assertThat(idsFor("iban", jan.iban())).containsExactly(transferId);

        search("iban", jan.iban())
                .andExpect(jsonPath("$.content[0].entries", hasSize(0)))
                .andExpect(jsonPath("$.content[0].initiatedBy.email").value(anna.email()));
    }

    @Test
    void ibanMayHaveSpacesAndSmallLetters() throws Exception {
        String typed = anna.iban().toLowerCase().replaceAll("(.{4})", "$1 ");

        assertThat(idsFor("iban", typed)).containsExactly(transferId, depositId);
    }

    @Test
    void unknownIbanFindsNothing() throws Exception {
        search("iban", "PL00000000000000000000000000")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content", hasSize(0)))
                .andExpect(jsonPath("$.totalElements").value(0))
                .andExpect(jsonPath("$.totalPages").value(0));
    }

    @Test
    void searchByType() throws Exception {
        assertThat(idsFor("iban", anna.iban(), "type", "CASH_DEPOSIT")).containsExactly(depositId);
        assertThat(idsFor("iban", anna.iban(), "type", "CASH_DEPOSIT", "type", "INTERNAL_TRANSFER"))
                .containsExactly(transferId, depositId);
        assertThat(idsFor("iban", anna.iban(), "type", "TAX")).isEmpty();
    }

    @Test
    void searchByStatusAndChannel() throws Exception {
        assertThat(idsFor("iban", anna.iban(), "status", "COMPLETED")).containsExactly(transferId, depositId);
        assertThat(idsFor("iban", anna.iban(), "status", "PENDING")).isEmpty();
        assertThat(idsFor("iban", anna.iban(), "channel", "ATM")).containsExactly(depositId);
        assertThat(idsFor("iban", anna.iban(), "channel", "WEB")).containsExactly(transferId);
    }

    @Test
    void searchByReference() throws Exception {
        String reference = JsonPath.read(body(details(transferId)), "$.reference");

        assertThat(idsFor("reference", " " + reference.toLowerCase() + " ")).containsExactly(transferId);
        assertThat(idsFor("reference", reference.substring(0, 15))).isEmpty();
    }

    @Test
    void daysAreWholeDaysInWarsaw() throws Exception {
        LocalDate day = LocalDate.of(2026, 7, 15);
        // Warsaw is two hours ahead of UTC in July: the first moment of the day and the last one before it
        createdAt(transferId, day.atStartOfDay(WARSAW).toInstant());
        createdAt(depositId, day.atStartOfDay(WARSAW).toInstant().minusMillis(1));

        assertThat(idsFor("iban", anna.iban(), "from", day.toString())).containsExactly(transferId);
        assertThat(idsFor("iban", anna.iban(), "to", day.minusDays(1).toString())).containsExactly(depositId);
        assertThat(idsFor("iban", anna.iban(), "from", day.toString(), "to", day.toString()))
                .containsExactly(transferId);
    }

    @Test
    void resultsArePaged() throws Exception {
        search("iban", anna.iban(), "page", "1", "size", "1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content", hasSize(1)))
                .andExpect(jsonPath("$.content[0].id").value(depositId.toString()))
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.size").value(1))
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.totalPages").value(2));
    }

    @Test
    void aPageTakesTheSameNumberOfQueriesHoweverManyTransactionsItHas() throws Exception {
        UUID savingsId = api.openAccountId(anna.token(), SAVINGS, null);
        String savingsIban = JsonPath.read(body(api.account(anna.token(), savingsId)), "$.iban");
        for (int i = 0; i < 3; i++) {
            api.transfer(anna.token(), anna.personalAccountId(), savingsIban, null, null, "1.00", newKey())
                    .andExpect(status().isCreated());
        }
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        boolean wasEnabled = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        try {
            statistics.clear();
            assertThat(service.search(byIban(anna.iban()), 0, 4).content()).hasSize(4);
            // account id by IBAN, the page with both accounts, the total, the initiators
            assertThat(statistics.getPrepareStatementCount()).isEqualTo(4);
        } finally {
            statistics.setStatisticsEnabled(wasEnabled);
        }
    }

    @Test
    void badParametersAreRefused() throws Exception {
        assertProblem(search("from", "2026-11-02", "to", "2026-11-01"), 400, "VALIDATION_ERROR");
        assertProblem(search("size", "101"), 400, "VALIDATION_ERROR");
        assertProblem(search("page", "-1"), 400, "VALIDATION_ERROR");
        assertProblem(search("type", "NOPE"), 400, "MALFORMED_REQUEST");
        assertProblem(search("status", "NOPE"), 400, "MALFORMED_REQUEST");
        assertProblem(search("channel", "NOPE"), 400, "MALFORMED_REQUEST");
        assertProblem(search("from", "01.11.2026"), 400, "MALFORMED_REQUEST");
    }

    @Test
    void unknownTransactionIsNotFound() throws Exception {
        assertProblem(details(UUID.randomUUID()), 404, "RESOURCE_NOT_FOUND");
    }

    @Test
    void customerHasNoAccess() throws Exception {
        String bearer = TestDataFactory.bearer(anna.token());

        assertProblem(mockMvc.perform(get(PATH).header(HttpHeaders.AUTHORIZATION, bearer)), 403, "ACCESS_DENIED");
        assertProblem(mockMvc.perform(get(PATH + "/" + transferId).header(HttpHeaders.AUTHORIZATION, bearer)),
                403, "ACCESS_DENIED");
    }

    private UUID postInterest() {
        return ledgerService.post(PostingCommand.builder()
                .type(TransactionType.INTEREST)
                .channel(Channel.SYSTEM)
                .sourceAccountId(accountService.getSystemAccountId(SystemAccountCode.BANK_INTEREST_EXPENSE))
                .targetAccountId(anna.personalAccountId())
                .amount(new BigDecimal("1.00"))
                .currency("PLN")
                .title("Interest")
                .senderName("Trio Bank")
                .recipientName("Anna Nowak")
                .build()).getId();
    }

    private void createdAt(UUID transactionId, Instant moment) {
        jdbc.update("UPDATE transactions SET created_at = ? WHERE id = ?",
                Timestamp.from(moment), transactionId);
    }

    private static TransactionSearchRequest byIban(String iban) {
        return new TransactionSearchRequest(null, null, null, null, null, iban, null);
    }

    private ResultActions details(UUID transactionId) throws Exception {
        return mockMvc.perform(get(PATH + "/" + transactionId).header(HttpHeaders.AUTHORIZATION, adminBearer));
    }

    /** @param params names and values in turn; a name may be repeated */
    private ResultActions search(String... params) throws Exception {
        var request = get(PATH).header(HttpHeaders.AUTHORIZATION, adminBearer);
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return mockMvc.perform(request);
    }

    private List<UUID> idsFor(String... params) throws Exception {
        List<String> ids = JsonPath.read(body(search(params).andExpect(status().isOk())), "$.content[*].id");
        return ids.stream().map(UUID::fromString).toList();
    }

}
