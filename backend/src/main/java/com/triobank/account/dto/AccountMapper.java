package com.triobank.account.dto;

import com.triobank.account.Account;
import com.triobank.product.AccountProduct;
import com.triobank.product.AccountType;

public final class AccountMapper {

    private AccountMapper() {
    }

    /** For customer accounts only; system accounts have no product. */
    public static AccountDto toDto(Account account) {
        AccountProduct product = account.getProduct();
        return new AccountDto(
                account.getId(),
                account.getIban(),
                account.getName(),
                product.getType(),
                product.getCode(),
                product.getName(),
                account.getCurrency(),
                account.getBalance(),
                account.getStatus(),
                product.getInterestRate(),
                product.getType() == AccountType.SAVINGS ? account.getAccruedInterest() : null,
                account.getOpenedAt());
    }

    /** Same as {@link #toDto}, plus the owner and the block reason. */
    public static AdminAccountDto toAdminDto(Account account) {
        AccountDto dto = toDto(account);
        return new AdminAccountDto(dto.id(), dto.iban(), dto.name(), dto.type(), dto.productCode(), dto.productName(),
                dto.currency(), dto.balance(), dto.status(), dto.interestRate(), dto.accruedInterest(), dto.openedAt(),
                account.getCustomer().getId(), account.getStatusReason());
    }

}
