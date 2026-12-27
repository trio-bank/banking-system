package com.triobank.admin;

import com.triobank.admin.dto.AdminTransactionDto;
import com.triobank.admin.dto.TransactionSearchRequest;
import com.triobank.common.web.PageResponse;
import com.triobank.ledger.transaction.Channel;
import com.triobank.ledger.transaction.TransactionStatus;
import com.triobank.ledger.transaction.TransactionType;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Admin: transactions", description = "Browsing all transactions of the bank")
@RestController
@RequestMapping("/api/v1/admin/transactions")
@ApiResponse(responseCode = "401", description = "UNAUTHENTICATED",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "403", description = "ACCESS_DENIED: not an admin",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
public class AdminTransactionController {

    private final AdminTransactionService adminTransactionService;

    public AdminTransactionController(AdminTransactionService adminTransactionService) {
        this.adminTransactionService = adminTransactionService;
    }

    @Operation(summary = "Search transactions",
            description = "All transactions, newest first, one page at a time, with entries left empty. "
                    + "Filters are optional and combine: from/to are whole days in Warsaw time, "
                    + "type can be repeated (?type=INTEREST&type=TAX), iban and reference must match exactly.")
    @ApiResponse(responseCode = "200", description = "One page of transactions")
    @ApiResponse(responseCode = "400", description = "VALIDATION_ERROR: page below 0, size outside 1-100, "
            + "to before from; MALFORMED_REQUEST: unknown type, status or channel, date not in yyyy-MM-dd",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @GetMapping
    public PageResponse<AdminTransactionDto> search(
            @Parameter(description = "First day, inclusive, e.g. 2026-11-01")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @Parameter(description = "Last day, inclusive; not before from")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @Parameter(description = "Only these types; all when left out")
            @RequestParam(name = "type", required = false) Set<TransactionType> types,
            @RequestParam(required = false) TransactionStatus status,
            @RequestParam(required = false) Channel channel,
            @Parameter(description = "IBAN of the sender or the recipient, the bank's own accounts included")
            @RequestParam(required = false) String iban,
            @Parameter(description = "Transaction reference, e.g. TB202610240000000123")
            @RequestParam(required = false) String reference,
            @Parameter(description = "Page number, from 0") @RequestParam(defaultValue = "0") @Min(0) int page,
            @Parameter(description = "Page size, 1-100") @RequestParam(defaultValue = "20") @Min(1) @Max(100)
            int size) {
        return adminTransactionService.search(
                new TransactionSearchRequest(from, to, types, status, channel, iban, reference), page, size);
    }

    @Operation(summary = "Transaction details",
            description = "Any transaction with its two ledger entries (debit first) and the user who started it.")
    @ApiResponse(responseCode = "200", description = "The transaction")
    @ApiResponse(responseCode = "404", description = "RESOURCE_NOT_FOUND: no such transaction",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @GetMapping("/{transactionId}")
    public AdminTransactionDto get(@PathVariable UUID transactionId) {
        return adminTransactionService.get(transactionId);
    }

}
