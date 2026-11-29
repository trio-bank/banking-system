package com.triobank.payment;

import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.ledger.LedgerQueryService;
import com.triobank.payment.dto.TransactionDto;
import com.triobank.payment.dto.TransactionMapper;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Transactions as customers see them.
 */
@Service
public class TransactionService {

    private final LedgerQueryService ledgerQueryService;

    public TransactionService(LedgerQueryService ledgerQueryService) {
        this.ledgerQueryService = ledgerQueryService;
    }

    /**
     * A transaction where one of the customer's accounts is the sender or the recipient.
     * Someone else's transaction looks the same as a missing one.
     */
    @Transactional(readOnly = true)
    public TransactionDto getForCustomer(UUID customerId, UUID transactionId) {
        return ledgerQueryService.findOfCustomer(transactionId, customerId)
                .map(transaction -> TransactionMapper.toDto(transaction, customerId))
                .orElseThrow(() -> new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "Transaction not found."));
    }

}
