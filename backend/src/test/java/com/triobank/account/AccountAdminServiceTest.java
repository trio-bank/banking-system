package com.triobank.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.triobank.account.dto.AdminAccountDto;
import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import com.triobank.auth.Role;
import com.triobank.auth.User;
import com.triobank.auth.UserQueryService;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.customer.Customer;
import com.triobank.product.AccountProduct;
import com.triobank.product.AccountType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;

class AccountAdminServiceTest {

    private static final String REASON = "Suspicious activity reported by customer";
    private static final String IP = "10.0.0.7";

    private final AccountRepository accounts = mock(AccountRepository.class);
    private final UserQueryService users = mock(UserQueryService.class);
    private final AuditService auditService = mock(AuditService.class);
    private final AccountAdminService service = new AccountAdminService(accounts, users, auditService);

    private final User admin = new User("admin@triobank.local", "hash", Role.ADMIN);
    private Account account;

    @BeforeEach
    void setUp() {
        AccountProduct product = mock(AccountProduct.class);
        when(product.getCurrency()).thenReturn("PLN");
        when(product.getType()).thenReturn(AccountType.PERSONAL);
        account = Account.openForCustomer(mock(Customer.class), product, "PL45999000121000000000000001", "Main",
                Instant.parse("2026-12-02T12:00:00Z"));
        when(accounts.findCustomerAccount(account.getId())).thenReturn(Optional.of(account));
        when(users.find(admin.getId())).thenReturn(Optional.of(admin));
    }

    @Test
    void blockActiveAccount() {
        AdminAccountDto result = block(REASON);

        assertThat(result.status()).isEqualTo(AccountStatus.BLOCKED);
        assertThat(result.statusReason()).isEqualTo(REASON);
        AuditEventCommand audit = audited();
        assertThat(audit.action()).isEqualTo(AuditAction.ACCOUNT_BLOCKED);
        assertThat(audit.actorUserId()).isEqualTo(admin.getId());
        assertThat(audit.actorEmail()).isEqualTo("admin@triobank.local");
        assertThat(audit.actorRole()).isEqualTo("ADMIN");
        assertThat(audit.targetType()).isEqualTo("ACCOUNT");
        assertThat(audit.targetId()).isEqualTo(account.getId());
        assertThat(audit.ipAddress()).isEqualTo(IP);
        assertThat(audit.details()).containsEntry("reason", REASON).containsEntry("previousStatus", "ACTIVE");
    }

    @Test
    void accountIsLockedBeforeItIsRead() {
        block(REASON);

        InOrder order = inOrder(accounts);
        order.verify(accounts).lockForUpdate(List.of(account.getId()));
        order.verify(accounts).findCustomerAccount(account.getId());
    }

    @Test
    void blockNeedsReason() {
        expectError(() -> block(null), ErrorCode.VALIDATION_ERROR);
        assertThat(account.getStatus()).isEqualTo(AccountStatus.ACTIVE);
    }

    @Test
    void unblockWithReasonReplacesTheBlockReason() {
        account.block(REASON);

        AdminAccountDto result = unblock("Checked with the customer");

        assertThat(result.status()).isEqualTo(AccountStatus.ACTIVE);
        assertThat(result.statusReason()).isEqualTo("Checked with the customer");
        AuditEventCommand audit = audited();
        assertThat(audit.action()).isEqualTo(AuditAction.ACCOUNT_UNBLOCKED);
        assertThat(audit.details()).containsEntry("previousStatus", "BLOCKED");
    }

    @Test
    void unblockWithoutReasonClearsTheOldOne() {
        account.block(REASON);

        assertThat(unblock(null).statusReason()).isNull();
        assertThat(audited().details()).doesNotContainKey("reason");
    }

    @Test
    void invalidTransitionsChangeNothing() {
        expectError(() -> unblock(null), ErrorCode.INVALID_STATE_TRANSITION);
        assertThat(account.getStatus()).isEqualTo(AccountStatus.ACTIVE);

        account.block(REASON);
        expectError(() -> block("Another reason"), ErrorCode.INVALID_STATE_TRANSITION);
        assertThat(account.getStatusReason()).isEqualTo(REASON);
        verify(auditService, never()).record(any());
    }

    @Test
    void unknownAccountIsNotFound() {
        UUID unknown = UUID.randomUUID();

        expectError(() -> service.block(admin.getId(), unknown, REASON, IP), ErrorCode.RESOURCE_NOT_FOUND);
        expectError(() -> service.unblock(admin.getId(), unknown, null, IP), ErrorCode.RESOURCE_NOT_FOUND);
    }

    private AdminAccountDto block(String reason) {
        return service.block(admin.getId(), account.getId(), reason, IP);
    }

    private AdminAccountDto unblock(String reason) {
        return service.unblock(admin.getId(), account.getId(), reason, IP);
    }

    private AuditEventCommand audited() {
        ArgumentCaptor<AuditEventCommand> captor = ArgumentCaptor.forClass(AuditEventCommand.class);
        verify(auditService).record(captor.capture());
        return captor.getValue();
    }

    private static void expectError(Runnable call, ErrorCode code) {
        assertThatThrownBy(call::run)
                .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.getCode()).isEqualTo(code));
    }

}
