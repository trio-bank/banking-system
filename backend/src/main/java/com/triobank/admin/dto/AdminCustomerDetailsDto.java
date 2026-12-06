package com.triobank.admin.dto;

import com.triobank.account.dto.AdminAccountDto;
import com.triobank.auth.dto.AdminUserDto;
import com.triobank.customer.dto.AdminCustomerProfileDto;
import java.util.List;

/**
 * Everything the admin sees about one customer: personal data with the full PESEL, the login user and all accounts.
 */
public record AdminCustomerDetailsDto(
        AdminCustomerProfileDto customer,
        AdminUserDto user,
        List<AdminAccountDto> accounts) {

    public AdminCustomerDetailsDto {
        accounts = List.copyOf(accounts);
    }

}
