package com.triobank.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import com.triobank.auth.dto.AdminUserDto;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class UserAdminServiceTest {

    private static final String REASON = "Suspicious activity reported by customer";
    private static final String IP = "10.0.0.7";
    private static final Instant NOW = Instant.parse("2026-12-02T12:00:00Z");

    private final UserRepository users = mock(UserRepository.class);
    private final AuditService auditService = mock(AuditService.class);
    private final UserStatusCache statusCache = mock(UserStatusCache.class);
    private final UserAdminService service = new UserAdminService(users, auditService, statusCache);

    private User admin;
    private User anna;

    @BeforeEach
    void setUp() {
        // stands in for the transaction the real service runs in
        TransactionSynchronizationManager.initSynchronization();
        admin = save(new User("admin@triobank.local", "hash", Role.ADMIN));
        anna = save(new User("anna@example.com", "hash", Role.CUSTOMER));
    }

    @AfterEach
    void tearDown() {
        TransactionSynchronizationManager.clearSynchronization();
    }

    @Test
    void blockActiveUser() {
        AdminUserDto result = service.block(admin.getId(), anna.getId(), REASON, IP);

        assertThat(result.status()).isEqualTo(UserStatus.BLOCKED);
        assertThat(result.statusReason()).isEqualTo(REASON);
        assertThat(anna.getStatus()).isEqualTo(UserStatus.BLOCKED);
        AuditEventCommand audit = audited();
        assertThat(audit.action()).isEqualTo(AuditAction.USER_BLOCKED);
        assertThat(audit.actorUserId()).isEqualTo(admin.getId());
        assertThat(audit.actorEmail()).isEqualTo("admin@triobank.local");
        assertThat(audit.actorRole()).isEqualTo("ADMIN");
        assertThat(audit.targetType()).isEqualTo("USER");
        assertThat(audit.targetId()).isEqualTo(anna.getId());
        assertThat(audit.ipAddress()).isEqualTo(IP);
        assertThat(audit.details()).containsEntry("reason", REASON).containsEntry("previousStatus", "ACTIVE");
    }

    @Test
    void blockLockedUser() {
        lock(anna);

        AdminUserDto result = service.block(admin.getId(), anna.getId(), REASON, IP);

        assertThat(result.status()).isEqualTo(UserStatus.BLOCKED);
        assertThat(audited().details()).containsEntry("previousStatus", "LOCKED");
    }

    @Test
    void blockNeedsReason() {
        assertThatThrownBy(() -> service.block(admin.getId(), anna.getId(), null, IP))
                .isInstanceOfSatisfying(ApiException.class,
                        ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.VALIDATION_ERROR));
        assertThat(anna.getStatus()).isEqualTo(UserStatus.ACTIVE);
    }

    @Test
    void adminCannotBlockThemself() {
        expectError(() -> service.block(admin.getId(), admin.getId(), REASON, IP), ErrorCode.SELF_ACTION_FORBIDDEN);
        assertThat(admin.getStatus()).isEqualTo(UserStatus.ACTIVE);
    }

    @Test
    void blockingBlockedUserIsInvalid() {
        service.block(admin.getId(), anna.getId(), REASON, IP);

        expectError(() -> service.block(admin.getId(), anna.getId(), REASON, IP), ErrorCode.INVALID_STATE_TRANSITION);
    }

    @Test
    void unknownUserIsNotFound() {
        UUID unknown = UUID.randomUUID();

        expectError(() -> service.block(admin.getId(), unknown, REASON, IP), ErrorCode.RESOURCE_NOT_FOUND);
        expectError(() -> service.unblock(admin.getId(), unknown, null, IP), ErrorCode.RESOURCE_NOT_FOUND);
        expectError(() -> service.unlock(admin.getId(), unknown, null, IP), ErrorCode.RESOURCE_NOT_FOUND);
    }

    @Test
    void unblockClearsLockAndSetsReason() {
        lock(anna);
        anna.block("first reason");

        AdminUserDto result = service.unblock(admin.getId(), anna.getId(), "Checked with the customer", IP);

        assertThat(result.status()).isEqualTo(UserStatus.ACTIVE);
        assertThat(result.statusReason()).isEqualTo("Checked with the customer");
        assertThat(result.failedLoginAttempts()).isZero();
        assertThat(result.lockedUntil()).isNull();
        AuditEventCommand audit = audited();
        assertThat(audit.action()).isEqualTo(AuditAction.USER_UNBLOCKED);
        assertThat(audit.details()).containsEntry("previousStatus", "BLOCKED");
    }

    @Test
    void unblockWithoutReasonClearsTheOldOne() {
        anna.block(REASON);

        AdminUserDto result = service.unblock(admin.getId(), anna.getId(), null, IP);

        assertThat(result.statusReason()).isNull();
        assertThat(audited().details()).doesNotContainKey("reason");
    }

    @Test
    void unblockingActiveOrLockedUserIsInvalid() {
        expectError(() -> service.unblock(admin.getId(), anna.getId(), null, IP), ErrorCode.INVALID_STATE_TRANSITION);
        lock(anna);
        expectError(() -> service.unblock(admin.getId(), anna.getId(), null, IP), ErrorCode.INVALID_STATE_TRANSITION);
    }

    @Test
    void unlockResetsFailedLogins() {
        lock(anna);

        AdminUserDto result = service.unlock(admin.getId(), anna.getId(), null, IP);

        assertThat(result.status()).isEqualTo(UserStatus.ACTIVE);
        assertThat(result.failedLoginAttempts()).isZero();
        assertThat(result.lockedUntil()).isNull();
        assertThat(audited().action()).isEqualTo(AuditAction.USER_UNLOCKED);
    }

    @Test
    void unlockKeepsTheBlockReason() {
        anna.block(REASON);
        anna.unblock("Old block reason");
        lock(anna);

        AdminUserDto result = service.unlock(admin.getId(), anna.getId(), "Customer called", IP);

        assertThat(result.statusReason()).isEqualTo("Old block reason");
        assertThat(audited().details()).containsEntry("reason", "Customer called");
    }

    @Test
    void unlockingActiveOrBlockedUserIsInvalid() {
        expectError(() -> service.unlock(admin.getId(), anna.getId(), null, IP), ErrorCode.INVALID_STATE_TRANSITION);
        anna.block(REASON);
        expectError(() -> service.unlock(admin.getId(), anna.getId(), null, IP), ErrorCode.INVALID_STATE_TRANSITION);
    }

    @Test
    void cacheIsEvictedOnlyAfterCommit() {
        service.block(admin.getId(), anna.getId(), REASON, IP);
        verify(statusCache, never()).evict(any());

        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);

        verify(statusCache).evict(anna.getId());
    }

    @Test
    void failedChangeEvictsNothing() {
        expectError(() -> service.unlock(admin.getId(), anna.getId(), null, IP), ErrorCode.INVALID_STATE_TRANSITION);

        assertThat(TransactionSynchronizationManager.getSynchronizations()).isEmpty();
        verify(auditService, never()).record(any());
    }

    private User save(User user) {
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        return user;
    }

    private static void lock(User user) {
        for (int i = 0; i < 5; i++) {
            user.registerFailedLogin(NOW, 5, Duration.ofMinutes(15));
        }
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
