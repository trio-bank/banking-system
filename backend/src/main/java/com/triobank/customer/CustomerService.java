package com.triobank.customer;

import com.triobank.auth.User;
import com.triobank.auth.UserStatus;
import com.triobank.common.config.BankProperties;
import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.common.pesel.PeselParser;
import com.triobank.customer.dto.AddressDto;
import com.triobank.customer.dto.CustomerMapper;
import com.triobank.customer.dto.CustomerProfileDto;
import java.time.Clock;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CustomerService {

    public static final int MIN_AGE = 18;

    private final CustomerRepository customers;
    private final Clock clock;
    private final BankProperties bank;

    public CustomerService(CustomerRepository customers, Clock clock, BankProperties bank) {
        this.customers = customers;
        this.clock = clock;
        this.bank = bank;
    }

    /**
     * Checks that a person with this PESEL may become a customer: nobody has registered with it yet,
     * and they are at least 18 today (bank time zone).
     *
     * @param pesel a PESEL that passed validation
     */
    @Transactional(readOnly = true)
    public void checkCanRegister(String pesel) {
        if (customers.existsByPesel(pesel)) {
            throw new ApiException(ErrorCode.PESEL_ALREADY_REGISTERED,
                    "A customer with this PESEL is already registered.");
        }
        LocalDate today = LocalDate.now(clock.withZone(bank.timeZone()));
        if (PeselParser.birthDate(pesel).plusYears(MIN_AGE).isAfter(today)) {
            throw new ApiException(ErrorCode.CUSTOMER_UNDERAGE,
                    "You must be at least " + MIN_AGE + " years old to open an account.");
        }
    }

    /**
     * Saves a new customer for the user. Call {@link #checkCanRegister} first.
     */
    @Transactional
    public Customer create(User user, NewCustomer data) {
        AddressDto address = data.address();
        Address residentialAddress = new Address(address.street().trim(), address.buildingNumber().trim(),
                blankToNull(address.apartmentNumber()), address.postalCode().trim(), address.city().trim(),
                address.countryOrDefault());
        Customer customer = new Customer(user, customers.nextCustomerNumber(), data.firstName().trim(),
                data.lastName().trim(), data.pesel(), PeselParser.birthDate(data.pesel()), data.phoneNumber(),
                residentialAddress);
        return customers.save(customer);
    }

    /**
     * @throws IllegalStateException if the user has no customer, which must not happen for role CUSTOMER
     */
    @Transactional(readOnly = true)
    public UUID getIdByUserId(UUID userId) {
        return customers.findByUserId(userId)
                .map(Customer::getId)
                .orElseThrow(() -> new IllegalStateException("User " + userId + " has no customer"));
    }

    /**
     * @throws IllegalStateException if the user has no customer, which must not happen for role CUSTOMER
     */
    @Transactional(readOnly = true)
    public CustomerProfileDto getProfileByUserId(UUID userId) {
        return customers.findByUserId(userId)
                .map(CustomerMapper::toProfile)
                .orElseThrow(() -> new IllegalStateException("User " + userId + " has no customer"));
    }

    /**
     * Locks the customer until the end of the caller's transaction. Two requests that open accounts
     * for the same customer then run one after another, so both can't pass the account limit check at once.
     *
     * @throws IllegalStateException if the customer does not exist, which must not happen for an id from a token
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Customer lockForAccountOpening(UUID customerId) {
        return customers.findByIdForUpdate(customerId)
                .orElseThrow(() -> new IllegalStateException("Customer " + customerId + " does not exist"));
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /**
     * Customers for the admin search, with their user loaded, ordered by last name, first name, id.
     *
     * @param text   part of a name, "first last" name, email, customer number or PESEL, any case; null for all
     * @param status only users with this status; null for all
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Page<Customer> search(String text, UserStatus status, Pageable pageable) {
        String pattern = text == null ? "%" : "%" + escapeLike(text.toLowerCase(Locale.ROOT)) + "%";
        Set<UserStatus> statuses = status == null ? EnumSet.allOf(UserStatus.class) : EnumSet.of(status);
        return customers.search(pattern, statuses, pageable);
    }

    /**
     * A customer with their user loaded, for the admin.
     *
     * @throws ApiException RESOURCE_NOT_FOUND if there is no such customer
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Customer getWithUser(UUID customerId) {
        return customers.findWithUser(customerId)
                .orElseThrow(() -> new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "Customer not found."));
    }

    /** Makes {@code %} and {@code _} in the text match only themselves; {@code !} is the escape character. */
    static String escapeLike(String text) {
        return text.replace("!", "!!").replace("%", "!%").replace("_", "!_");
    }

}
