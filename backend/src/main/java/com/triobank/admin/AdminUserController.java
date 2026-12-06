package com.triobank.admin;

import com.triobank.admin.dto.StatusChangeRequest;
import com.triobank.auth.UserAdminService;
import com.triobank.auth.dto.AdminUserDto;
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

@Tag(name = "Admin: users", description = "Blocking and unlocking users")
@RestController
@RequestMapping("/api/v1/admin/users/{userId}")
@ApiResponse(responseCode = "400", description = "VALIDATION_ERROR: reason missing (block) or not 5-255 characters",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "401", description = "UNAUTHENTICATED",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "403", description = "ACCESS_DENIED: not an admin",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "404", description = "RESOURCE_NOT_FOUND: no such user",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "409", description = "INVALID_STATE_TRANSITION: the user's status does not allow it; "
        + "CONCURRENT_MODIFICATION: changed at the same time, retry",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
public class AdminUserController {

    private final UserAdminService userAdminService;

    public AdminUserController(UserAdminService userAdminService) {
        this.userAdminService = userAdminService;
    }

    @Operation(summary = "Block a user",
            description = "Active or locked user → BLOCKED. The user can't log in, and their existing token stops "
                    + "working at once. A reason is required.")
    @ApiResponse(responseCode = "200", description = "The blocked user")
    @ApiResponse(responseCode = "422", description = "SELF_ACTION_FORBIDDEN: an admin can't block themself",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @PostMapping("/block")
    public AdminUserDto block(@Parameter(hidden = true) @CurrentUser AuthenticatedUser caller,
                              @PathVariable UUID userId,
                              @Valid @RequestBody StatusChangeRequest request,
                              HttpServletRequest httpRequest) {
        return userAdminService.block(caller.userId(), userId, request.reason(), httpRequest.getRemoteAddr());
    }

    @Operation(summary = "Unblock a user", description = "BLOCKED → ACTIVE, failed logins reset. The reason is optional.")
    @ApiResponse(responseCode = "200", description = "The unblocked user")
    @PostMapping("/unblock")
    public AdminUserDto unblock(@Parameter(hidden = true) @CurrentUser AuthenticatedUser caller,
                                @PathVariable UUID userId,
                                @Valid @RequestBody(required = false) StatusChangeRequest request,
                                HttpServletRequest httpRequest) {
        return userAdminService.unblock(caller.userId(), userId, reasonOf(request), httpRequest.getRemoteAddr());
    }

    @Operation(summary = "Unlock a user",
            description = "Lifts the lock after failed logins: LOCKED → ACTIVE, failed logins reset. "
                    + "The reason is optional.")
    @ApiResponse(responseCode = "200", description = "The unlocked user")
    @PostMapping("/unlock")
    public AdminUserDto unlock(@Parameter(hidden = true) @CurrentUser AuthenticatedUser caller,
                               @PathVariable UUID userId,
                               @Valid @RequestBody(required = false) StatusChangeRequest request,
                               HttpServletRequest httpRequest) {
        return userAdminService.unlock(caller.userId(), userId, reasonOf(request), httpRequest.getRemoteAddr());
    }

    private static String reasonOf(StatusChangeRequest request) {
        return request == null ? null : request.reason();
    }

}
