package com.triobank.payment;

import com.triobank.common.web.AuthenticatedUser;
import com.triobank.common.web.CurrentUser;
import com.triobank.payment.dto.TransactionDto;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.UUID;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Transactions", description = "Details of the caller's transactions")
@RestController
@RequestMapping("/api/v1/transactions")
public class TransactionController {

    private final TransactionService transactionService;

    public TransactionController(TransactionService transactionService) {
        this.transactionService = transactionService;
    }

    @Operation(summary = "Transaction details",
            description = "A transaction where one of the caller's accounts is the sender or the recipient. "
                    + "ownAccount marks the caller's side; the bank's own accounts are shown as Trio Bank "
                    + "without an IBAN. Names are the ones saved when the transaction was made.")
    @ApiResponse(responseCode = "200", description = "The transaction")
    @ApiResponse(responseCode = "401", description = "UNAUTHENTICATED",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "ACCESS_DENIED: not a customer",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "RESOURCE_NOT_FOUND: no such transaction, or not the caller's",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @GetMapping("/{transactionId}")
    public TransactionDto transaction(@Parameter(hidden = true) @CurrentUser AuthenticatedUser caller,
                                      @PathVariable UUID transactionId) {
        return transactionService.getForCustomer(caller.customerId(), transactionId);
    }

}
