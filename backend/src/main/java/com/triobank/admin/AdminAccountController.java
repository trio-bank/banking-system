package com.triobank.admin;

import com.triobank.account.AccountAdminService;
import com.triobank.account.dto.AdminAccountDto;
import com.triobank.admin.dto.StatusChangeRequest;
import com.triobank.common.web.AuthenticatedUser;
import com.triobank.common.web.CurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Admin: accounts", description = "Blocking and unblocking customer accounts")
@RestController
@RequestMapping("/api/v1/admin/accounts/{accountId}")
@ApiResponse(responseCode = "400", description = "VALIDATION_ERROR: reason missing (block) or not 5-255 characters",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "401", description = "UNAUTHENTICATED",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "403", description = "ACCESS_DENIED: not an admin",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "404", description = "RESOURCE_NOT_FOUND: no such customer account",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "409", description = "INVALID_STATE_TRANSITION: the account's status does not allow it",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
public class AdminAccountController {

    private final AccountAdminService accountAdminService;

    public AdminAccountController(AccountAdminService accountAdminService) {
        this.accountAdminService = accountAdminService;
    }

    @Operation(summary = "Block an account",
            description = "ACTIVE → BLOCKED. The account can neither send nor receive money. A reason is required.")
    @ApiResponse(responseCode = "200", description = "The blocked account")
    @PostMapping("/block")
    public AdminAccountDto block(@Parameter(hidden = true) @CurrentUser AuthenticatedUser caller,
                                 @PathVariable UUID accountId,
                                 @Valid @RequestBody StatusChangeRequest request,
                                 HttpServletRequest httpRequest) {
        return accountAdminService.block(caller.userId(), accountId, request.reason(), httpRequest.getRemoteAddr());
    }

    @Operation(summary = "Unblock an account", description = "BLOCKED → ACTIVE. The reason is optional.")
    @ApiResponse(responseCode = "200", description = "The unblocked account")
    @PostMapping("/unblock")
    public AdminAccountDto unblock(@Parameter(hidden = true) @CurrentUser AuthenticatedUser caller,
                                   @PathVariable UUID accountId,
                                   @Valid @RequestBody(required = false) StatusChangeRequest request,
                                   HttpServletRequest httpRequest) {
        String reason = request == null ? null : request.reason();
        return accountAdminService.unblock(caller.userId(), accountId, reason, httpRequest.getRemoteAddr());
    }

}
