package com.triobank.auth;

import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import com.triobank.auth.dto.AdminUserDto;
import com.triobank.auth.dto.AdminUserMapper;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.common.error.FieldErrorCode;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Admin changes of a user's status: block, unblock, and lifting a lock after failed logins.
 * Every change is audited, and existing tokens see it on their next request.
 */
@Service
public class UserAdminService {

    private final UserRepository users;
    private final AuditService auditService;
    private final UserStatusCache statusCache;

    public UserAdminService(UserRepository users, AuditService auditService, UserStatusCache statusCache) {
        this.users = users;
        this.auditService = auditService;
        this.statusCache = statusCache;
    }

    /**
     * @param reason    required; already trimmed and length-checked by the request
     * @param ipAddress where the request came from, for the audit log
     * @throws ApiException VALIDATION_ERROR without a reason, RESOURCE_NOT_FOUND for an unknown user,
     *                      SELF_ACTION_FORBIDDEN when the admin blocks themself,
     *                      INVALID_STATE_TRANSITION if the user is already blocked
     */
    @Transactional
    public AdminUserDto block(UUID adminId, UUID userId, String reason, String ipAddress) {
        if (reason == null) {
            throw ApiException.fieldError("reason", FieldErrorCode.REQUIRED, "A reason is required to block a user.");
        }
        User user = find(userId);
        if (user.getId().equals(adminId)) {
            throw new ApiException(ErrorCode.SELF_ACTION_FORBIDDEN, "You cannot block yourself.");
        }
        return change(adminId, user, AuditAction.USER_BLOCKED, reason, ipAddress, u -> u.block(reason));
    }

    /**
     * @param reason may be null
     * @throws ApiException RESOURCE_NOT_FOUND for an unknown user, INVALID_STATE_TRANSITION if the user is not blocked
     */
    @Transactional
    public AdminUserDto unblock(UUID adminId, UUID userId, String reason, String ipAddress) {
        return change(adminId, find(userId), AuditAction.USER_UNBLOCKED, reason, ipAddress, u -> u.unblock(reason));
    }

    /**
     * @param reason may be null; goes only to the audit log
     * @throws ApiException RESOURCE_NOT_FOUND for an unknown user, INVALID_STATE_TRANSITION if the user is not locked
     */
    @Transactional
    public AdminUserDto unlock(UUID adminId, UUID userId, String reason, String ipAddress) {
        return change(adminId, find(userId), AuditAction.USER_UNLOCKED, reason, ipAddress, User::unlock);
    }

    private AdminUserDto change(UUID adminId, User user, AuditAction action, String reason, String ipAddress,
                                Consumer<User> transition) {
        UserStatus previous = user.getStatus();
        transition.accept(user);

        User admin = users.findById(adminId).orElseThrow(() -> new ApiException(ErrorCode.UNAUTHENTICATED,
                "A valid access token is required."));
        Map<String, Object> details = new HashMap<>();
        details.put("previousStatus", previous.name());
        if (reason != null) {
            details.put("reason", reason);
        }
        auditService.record(AuditEventCommand.builder()
                .action(action)
                .actorUserId(admin.getId())
                .actorEmail(admin.getEmail())
                .actorRole(admin.getRole().name())
                .targetType("USER")
                .targetId(user.getId())
                .ipAddress(ipAddress)
                .details(details)
                .build());
        evictAfterCommit(user.getId());
        return AdminUserMapper.toDto(user);
    }

    // Evicting before the commit would let a parallel request cache the old status again for the whole TTL.
    private void evictAfterCommit(UUID userId) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                statusCache.evict(userId);
            }
        });
    }

    private User find(UUID userId) {
        return users.findById(userId)
                .orElseThrow(() -> new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "User not found."));
    }

}
