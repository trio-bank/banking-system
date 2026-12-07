package com.triobank.admin;

import com.triobank.admin.dto.AdminCustomerDetailsDto;
import com.triobank.admin.dto.AdminCustomerSummaryDto;
import com.triobank.auth.UserStatus;
import com.triobank.common.web.PageResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.UUID;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Admin: customers", description = "Finding customers and looking at their details")
@RestController
@RequestMapping("/api/v1/admin/customers")
@ApiResponse(responseCode = "401", description = "UNAUTHENTICATED",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "403", description = "ACCESS_DENIED: not an admin",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
public class AdminCustomerController {

    private final AdminCustomerService adminCustomerService;

    public AdminCustomerController(AdminCustomerService adminCustomerService) {
        this.adminCustomerService = adminCustomerService;
    }

    @Operation(summary = "Search customers",
            description = "Matches part of the first or last name, \"first last\" name, email, customer number or "
                    + "PESEL, ignoring case. Without a query lists all customers. Ordered by last name, first name.")
    @ApiResponse(responseCode = "200", description = "One page of customers")
    @ApiResponse(responseCode = "400", description = "VALIDATION_ERROR: query not 2-100 characters, page below 0, "
            + "size outside 1-100; MALFORMED_REQUEST: unknown userStatus",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @GetMapping
    public PageResponse<AdminCustomerSummaryDto> search(
            @Parameter(description = "Text to look for, at least 2 characters; all customers when left out")
            @RequestParam(required = false) String query,
            @Parameter(description = "Only users with this status; all when left out")
            @RequestParam(required = false) UserStatus userStatus,
            @Parameter(description = "Page number, from 0") @RequestParam(defaultValue = "0") @Min(0) int page,
            @Parameter(description = "Page size, 1-100") @RequestParam(defaultValue = "20") @Min(1) @Max(100)
            int size) {
        return adminCustomerService.search(query, userStatus, page, size);
    }

    @Operation(summary = "Customer details",
            description = "Personal data with the full PESEL, the login user (status, failed logins, lock) "
                    + "and all accounts, blocked ones too.")
    @ApiResponse(responseCode = "200", description = "The customer")
    @ApiResponse(responseCode = "404", description = "RESOURCE_NOT_FOUND: no such customer",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @GetMapping("/{customerId}")
    public AdminCustomerDetailsDto get(@PathVariable UUID customerId) {
        return adminCustomerService.getDetails(customerId);
    }

}
