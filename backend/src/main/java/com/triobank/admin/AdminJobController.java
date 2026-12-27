package com.triobank.admin;

import com.triobank.admin.dto.JobRunResponse;
import com.triobank.common.config.FeatureProperties;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.interest.InterestService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.LocalDate;
import java.time.YearMonth;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Admin: jobs", description = "Running the interest jobs by hand, only in local and demo")
@RestController
@RequestMapping("/api/v1/admin/jobs")
@EnableConfigurationProperties(FeatureProperties.class)
@ApiResponse(responseCode = "200", description = "What the job did")
@ApiResponse(responseCode = "400", description = "MALFORMED_REQUEST: parameter missing or in the wrong format",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "401", description = "UNAUTHENTICATED",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "403", description = "ACCESS_DENIED: not an admin",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
@ApiResponse(responseCode = "404", description = "FEATURE_DISABLED: not available in this environment",
        content = @Content(mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
public class AdminJobController {

    private final InterestService interestService;
    private final FeatureProperties features;

    public AdminJobController(InterestService interestService, FeatureProperties features) {
        this.interestService = interestService;
        this.features = features;
    }

    /** Runs before the parameters are read, so a disabled endpoint is a 404 whatever was sent. */
    @ModelAttribute
    void requireEnabled() {
        if (!features.demoJobsEndpoint()) {
            throw new ApiException(ErrorCode.FEATURE_DISABLED, "This feature is not available in this environment.");
        }
    }

    @Operation(summary = "Run the interest accrual",
            description = "Adds one day of interest to every active savings account with money on it. A day that was "
                    + "already counted is skipped. Any date is accepted, but after a future one the nightly job "
                    + "skips the accounts until that day has passed.")
    @PostMapping("/interest-accrual")
    public JobRunResponse accrue(
            @Parameter(description = "Day to accrue interest for", example = "2026-10-23")
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return JobRunResponse.from(interestService.accrue(date));
    }

    @Operation(summary = "Run the interest capitalization",
            description = "Pays out all interest accrued so far on every active savings account and withholds 19% tax. "
                    + "The month goes into the transaction titles.")
    @PostMapping("/interest-capitalization")
    public JobRunResponse capitalize(
            @Parameter(description = "Month to pay out the interest for", example = "2026-10",
                    schema = @Schema(type = "string"))
            @RequestParam YearMonth month) {
        return JobRunResponse.from(interestService.capitalize(month));
    }

}
