package com.triobank.payment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.triobank.account.Account;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.customer.Customer;
import com.triobank.ledger.LedgerQueryService;
import com.triobank.ledger.Transaction;
import com.triobank.payment.dto.TransactionDto;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class TransactionServiceTest {

    private static final UUID CUSTOMER_ID = UUID.randomUUID();
    private static final UUID TRANSACTION_ID = UUID.randomUUID();

    private final LedgerQueryService ledgerQueryService = mock(LedgerQueryService.class);
    private final TransactionService service = new TransactionService(ledgerQueryService);

    @Test
    void ownTransactionIsMappedForTheCaller() {
        Transaction transaction = mock(Transaction.class);
        when(transaction.getId()).thenReturn(TRANSACTION_ID);
        when(transaction.getSenderName()).thenReturn("Trio Bank");
        when(transaction.getRecipientName()).thenReturn("Anna Nowak");
        Account bank = mock(Account.class);
        when(bank.isSystem()).thenReturn(true);
        Account own = customerAccount(CUSTOMER_ID, "PL45999000121000000000000001");
        when(transaction.getSourceAccount()).thenReturn(bank);
        when(transaction.getTargetAccount()).thenReturn(own);
        when(ledgerQueryService.findOfCustomer(TRANSACTION_ID, CUSTOMER_ID)).thenReturn(Optional.of(transaction));

        TransactionDto dto = service.getForCustomer(CUSTOMER_ID, TRANSACTION_ID);

        assertThat(dto.id()).isEqualTo(TRANSACTION_ID);
        assertThat(dto.sender().name()).isEqualTo("Trio Bank");
        assertThat(dto.sender().iban()).isNull();
        assertThat(dto.sender().ownAccount()).isFalse();
        assertThat(dto.recipient().iban()).isEqualTo("PL45999000121000000000000001");
        assertThat(dto.recipient().ownAccount()).isTrue();
    }

    @Test
    void missingOrForeignTransactionIsNotFound() {
        when(ledgerQueryService.findOfCustomer(TRANSACTION_ID, CUSTOMER_ID)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.getForCustomer(CUSTOMER_ID, TRANSACTION_ID))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.getCode()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
    }

    private static Account customerAccount(UUID customerId, String iban) {
        Customer customer = mock(Customer.class);
        when(customer.getId()).thenReturn(customerId);
        Account account = mock(Account.class);
        when(account.getCustomer()).thenReturn(customer);
        when(account.getIban()).thenReturn(iban);
        return account;
    }

}
