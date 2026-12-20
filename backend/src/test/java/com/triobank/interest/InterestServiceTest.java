package com.triobank.interest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.triobank.account.AccountService;
import com.triobank.audit.AuditAction;
import com.triobank.audit.AuditEventCommand;
import com.triobank.audit.AuditService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class InterestServiceTest {

    private static final LocalDate DAY = LocalDate.of(2026, 12, 16);
    private static final Instant NOW = Instant.parse("2026-12-16T23:05:00Z");

    @Mock
    private AccountService accountService;

    @Mock
    private InterestAccountStep step;

    @Mock
    private AuditService auditService;

    private InterestService service;

    @BeforeEach
    void setUp() {
        service = new InterestService(accountService, step, auditService, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    @Test
    void oneFailingAccountDoesNotStopTheOthers() {
        UUID accrued = UUID.randomUUID();
        UUID failing = UUID.randomUUID();
        UUID skipped = UUID.randomUUID();
        when(accountService.listIdsForAccrual()).thenReturn(List.of(accrued, failing, skipped));
        when(step.accrue(accrued, DAY)).thenReturn(AccrualOutcome.ACCRUED);
        when(step.accrue(failing, DAY)).thenThrow(new IllegalStateException("boom"));
        when(step.accrue(skipped, DAY)).thenReturn(AccrualOutcome.SKIPPED);

        JobRunResult result = service.accrue(DAY);

        assertThat(result).isEqualTo(new JobRunResult(InterestJob.INTEREST_ACCRUAL, "2026-12-16", 1, 1, 1, 0,
                NOW, NOW));
    }

    @Test
    void writesOneAuditEventPerRun() {
        when(accountService.listIdsForAccrual()).thenReturn(List.of());

        service.accrue(DAY);

        ArgumentCaptor<AuditEventCommand> captor = ArgumentCaptor.forClass(AuditEventCommand.class);
        verify(auditService).record(captor.capture());
        AuditEventCommand event = captor.getValue();
        assertThat(event.action()).isEqualTo(AuditAction.INTEREST_ACCRUAL_RUN);
        assertThat(event.actorRole()).isEqualTo("SYSTEM");
        assertThat(event.targetType()).isEqualTo("JOB");
        assertThat(event.actorUserId()).isNull();
        assertThat(event.details()).containsEntry("day", "2026-12-16")
                .containsEntry("processedAccounts", 0)
                .containsEntry("skippedAccounts", 0)
                .containsEntry("failedAccounts", 0);
    }

}
