package com.triobank.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.triobank.account.AccountService;
import com.triobank.admin.dto.AdminCustomerSummaryDto;
import com.triobank.auth.Role;
import com.triobank.auth.User;
import com.triobank.auth.UserStatus;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.common.web.PageResponse;
import com.triobank.customer.Customer;
import com.triobank.customer.CustomerService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

class AdminCustomerServiceTest {

    private final CustomerService customerService = mock(CustomerService.class);
    private final AccountService accountService = mock(AccountService.class);
    private final AdminCustomerService service = new AdminCustomerService(customerService, accountService);

    @Test
    void summaryHasAccountCountAndZeroForCustomersWithoutAccounts() {
        Customer anna = customer("Anna");
        Customer ewa = customer("Ewa");
        when(customerService.search(eq("nowak"), isNull(), any()))
                .thenReturn(new PageImpl<>(List.of(anna, ewa), PageRequest.of(0, 20), 2));
        UUID annaId = anna.getId();
        List<UUID> ids = List.of(annaId, ewa.getId());
        when(accountService.countByCustomers(ids)).thenReturn(Map.of(annaId, 3L));

        PageResponse<AdminCustomerSummaryDto> page = service.search("  nowak ", null, 0, 20);

        assertThat(page.totalElements()).isEqualTo(2);
        assertThat(page.content()).extracting(AdminCustomerSummaryDto::firstName, AdminCustomerSummaryDto::accountsCount)
                .containsExactly(tuple("Anna", 3L),
                        tuple("Ewa", 0L));
        assertThat(page.content().getFirst().userStatus()).isEqualTo(UserStatus.ACTIVE);
        assertThat(page.content().getFirst().userId()).isEqualTo(anna.getUser().getId());
    }

    @Test
    void blankQueryMeansEveryone() {
        when(customerService.search(isNull(), eq(UserStatus.BLOCKED), any()))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(1, 5), 0));

        PageResponse<AdminCustomerSummaryDto> page = service.search("   ", UserStatus.BLOCKED, 1, 5);

        assertThat(page.content()).isEmpty();
        assertThat(page.page()).isEqualTo(1);
        assertThat(page.size()).isEqualTo(5);
    }

    @Test
    void queryMustBe2To100CharactersAfterTrim() {
        assertThatThrownBy(() -> service.search(" a ", null, 0, 20))
                .isInstanceOfSatisfying(ApiException.class,
                        ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.VALIDATION_ERROR));
        assertThatThrownBy(() -> service.search("x".repeat(101), null, 0, 20))
                .isInstanceOf(ApiException.class);
        verify(customerService, never()).search(any(), any(), any());
        verify(accountService, never()).countByCustomers(anyCollection());
    }

    @Test
    void unknownCustomerIsNotFound() {
        UUID id = UUID.randomUUID();
        when(customerService.getWithUser(id))
                .thenThrow(new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "Customer not found."));

        assertThatThrownBy(() -> service.getDetails(id))
                .isInstanceOfSatisfying(ApiException.class,
                        ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        verify(accountService, never()).listForAdmin(any());
    }

    private static Customer customer(String firstName) {
        Customer customer = mock(Customer.class);
        User user = new User(firstName.toLowerCase() + "@example.com", "hash", Role.CUSTOMER);
        when(customer.getId()).thenReturn(UUID.randomUUID());
        when(customer.getUser()).thenReturn(user);
        when(customer.getFirstName()).thenReturn(firstName);
        when(customer.getLastName()).thenReturn("Nowak");
        when(customer.getCustomerNumber()).thenReturn("10000001");
        return customer;
    }

}
