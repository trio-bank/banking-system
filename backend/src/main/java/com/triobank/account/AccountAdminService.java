package com.triobank.account;

import com.triobank.account.dto.AccountMapper;
import com.triobank.account.dto.AdminAccountDto;
import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import com.triobank.auth.User;
import com.triobank.auth.UserQueryService;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.common.error.FieldErrorCode;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Admin changes of a customer account's status. A blocked account can neither send nor receive money.
 * The bank's own accounts can't be changed here and look like missing ones.
 */
@Service
public class AccountAdminService {

    private final AccountRepository accounts;
    private final UserQueryService userQueryService;
    private final AuditService auditService;

    public AccountAdminService(AccountRepository accounts, UserQueryService userQueryService,
                               AuditService auditService) {
        this.accounts = accounts;
        this.userQueryService = userQueryService;
        this.auditService = auditService;
    }

    /**
     * @param reason    required; already trimmed and length-checked by the request
     * @param ipAddress where the request came from, for the audit log
     * @throws ApiException VALIDATION_ERROR without a reason, RESOURCE_NOT_FOUND for an unknown account,
     *                      INVALID_STATE_TRANSITION if the account is not active
     */
    @Transactional
    public AdminAccountDto block(UUID adminId, UUID accountId, String reason, String ipAddress) {
        if (reason == null) {
            throw ApiException.fieldError("reason", FieldErrorCode.REQUIRED,
                    "A reason is required to block an account.");
        }
        return change(adminId, accountId, AuditAction.ACCOUNT_BLOCKED, reason, ipAddress, a -> a.block(reason));
    }

    /**
     * @param reason    may be null
     * @param ipAddress where the request came from, for the audit log
     * @throws ApiException RESOURCE_NOT_FOUND for an unknown account,
     *                      INVALID_STATE_TRANSITION if the account is not blocked
     */
    @Transactional
    public AdminAccountDto unblock(UUID adminId, UUID accountId, String reason, String ipAddress) {
        return change(adminId, accountId, AuditAction.ACCOUNT_UNBLOCKED, reason, ipAddress, a -> a.unblock(reason));
    }

    private AdminAccountDto change(UUID adminId, UUID accountId, AuditAction action, String reason, String ipAddress,
                                   Consumer<Account> transition) {
        // Lock before reading: a transfer that is already running finishes first, the next one sees the new status.
        accounts.lockForUpdate(List.of(accountId));
        Account account = accounts.findCustomerAccount(accountId)
                .orElseThrow(() -> new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "Account not found."));
        AccountStatus previous = account.getStatus();
        transition.accept(account);

        User admin = userQueryService.find(adminId).orElseThrow(() -> new ApiException(ErrorCode.UNAUTHENTICATED,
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
                .targetType("ACCOUNT")
                .targetId(account.getId())
                .ipAddress(ipAddress)
                .details(details)
                .build());
        return AccountMapper.toAdminDto(account);
    }

}
