package com.triobank.admin;

import com.triobank.account.AccountService;
import com.triobank.admin.dto.AdminTransactionDto;
import com.triobank.admin.dto.AdminTransactionMapper;
import com.triobank.admin.dto.TransactionSearchRequest;
import com.triobank.auth.User;
import com.triobank.auth.UserQueryService;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.common.error.FieldErrorCode;
import com.triobank.common.web.PageResponse;
import com.triobank.ledger.LedgerQueryService;
import com.triobank.ledger.Transaction;
import com.triobank.ledger.dto.TransactionFilter;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * All transactions of the bank, for the admin. Puts together data from the ledger, account and auth modules.
 */
@Service
public class AdminTransactionService {

    private final LedgerQueryService ledgerQueryService;
    private final AccountService accountService;
    private final UserQueryService userQueryService;

    public AdminTransactionService(LedgerQueryService ledgerQueryService, AccountService accountService,
                                   UserQueryService userQueryService) {
        this.ledgerQueryService = ledgerQueryService;
        this.accountService = accountService;
        this.userQueryService = userQueryService;
    }

    /**
     * One page of transactions, newest first, without their ledger entries.
     * An IBAN that is not in the bank finds nothing.
     *
     * @throws ApiException VALIDATION_ERROR if {@code to} is before {@code from}
     */
    @Transactional(readOnly = true)
    public PageResponse<AdminTransactionDto> search(TransactionSearchRequest request, int page, int size) {
        if (request.hasReversedDates()) {
            throw ApiException.fieldError("to", FieldErrorCode.OUT_OF_RANGE, "to must not be before from.");
        }
        UUID accountId = null;
        if (request.iban() != null) {
            Optional<UUID> found = accountService.findIdByIban(request.iban());
            if (found.isEmpty()) {
                return new PageResponse<>(List.of(), page, size, 0, 0);
            }
            accountId = found.get();
        }
        Page<Transaction> transactions = ledgerQueryService.searchTransactions(
                new TransactionFilter(request.from(), request.to(), request.types(), request.status(),
                        request.channel(), accountId, request.reference()), page, size);

        Map<UUID, User> initiators = userQueryService.findAll(transactions.stream()
                .map(Transaction::getInitiatedByUserId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        return PageResponse.from(transactions, transaction -> AdminTransactionMapper.toDto(transaction,
                initiatorOf(transaction, initiators), List.of()));
    }

    /**
     * One transaction with both of its ledger entries.
     *
     * @throws ApiException RESOURCE_NOT_FOUND if there is no such transaction
     */
    @Transactional(readOnly = true)
    public AdminTransactionDto get(UUID transactionId) {
        Transaction transaction = ledgerQueryService.findTransaction(transactionId)
                .orElseThrow(() -> new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "Transaction not found."));
        UUID initiatorId = transaction.getInitiatedByUserId();
        User initiator = initiatorId == null ? null : userQueryService.find(initiatorId).orElse(null);
        return AdminTransactionMapper.toDto(transaction, initiator, ledgerQueryService.getEntries(transactionId));
    }

    private static User initiatorOf(Transaction transaction, Map<UUID, User> initiators) {
        UUID id = transaction.getInitiatedByUserId();
        return id == null ? null : initiators.get(id);
    }

}
