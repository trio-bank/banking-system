package com.triobank.admin;

import com.triobank.account.AccountService;
import com.triobank.admin.dto.AdminCustomerDetailsDto;
import com.triobank.admin.dto.AdminCustomerSummaryDto;
import com.triobank.auth.User;
import com.triobank.auth.UserStatus;
import com.triobank.auth.dto.AdminUserMapper;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.FieldErrorCode;
import com.triobank.common.web.PageResponse;
import com.triobank.customer.Customer;
import com.triobank.customer.CustomerService;
import com.triobank.customer.dto.CustomerMapper;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customer search and customer details for the admin. Puts together data from the customer, auth and account modules.
 */
@Service
public class AdminCustomerService {

    static final int MIN_QUERY_LENGTH = 2;
    static final int MAX_QUERY_LENGTH = 100;

    private final CustomerService customerService;
    private final AccountService accountService;

    public AdminCustomerService(CustomerService customerService, AccountService accountService) {
        this.customerService = customerService;
        this.accountService = accountService;
    }

    /**
     * @param query  part of a name, email, customer number or PESEL; trimmed, blank means everyone
     * @param status only users with this status; null for all
     * @throws ApiException VALIDATION_ERROR if the trimmed query is shorter than 2 or longer than 100 characters
     */
    @Transactional(readOnly = true)
    public PageResponse<AdminCustomerSummaryDto> search(String query, UserStatus status, int page, int size) {
        String text = normalize(query);
        Page<Customer> customers = customerService.search(text, status, PageRequest.of(page, size));
        Map<UUID, Long> accountCounts = accountService.countByCustomers(
                customers.map(Customer::getId).getContent());
        return PageResponse.from(customers, customer -> toSummary(customer, accountCounts));
    }

    /**
     * @throws ApiException RESOURCE_NOT_FOUND if there is no such customer
     */
    @Transactional(readOnly = true)
    public AdminCustomerDetailsDto getDetails(UUID customerId) {
        Customer customer = customerService.getWithUser(customerId);
        return new AdminCustomerDetailsDto(
                CustomerMapper.toAdminProfile(customer),
                AdminUserMapper.toDto(customer.getUser()),
                accountService.listForAdmin(customerId));
    }

    private static String normalize(String query) {
        if (query == null || query.isBlank()) {
            return null;
        }
        String text = query.trim();
        if (text.length() < MIN_QUERY_LENGTH) {
            throw ApiException.fieldError("query", FieldErrorCode.TOO_SHORT,
                    "Enter at least " + MIN_QUERY_LENGTH + " characters.");
        }
        if (text.length() > MAX_QUERY_LENGTH) {
            throw ApiException.fieldError("query", FieldErrorCode.TOO_LONG,
                    "Enter at most " + MAX_QUERY_LENGTH + " characters.");
        }
        return text;
    }

    private static AdminCustomerSummaryDto toSummary(Customer customer, Map<UUID, Long> accountCounts) {
        User user = customer.getUser();
        return new AdminCustomerSummaryDto(customer.getId(), user.getId(), customer.getCustomerNumber(),
                customer.getFirstName(), customer.getLastName(), user.getEmail(), user.getStatus(),
                accountCounts.getOrDefault(customer.getId(), 0L), customer.getCreatedAt());
    }

}
