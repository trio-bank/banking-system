package com.triobank.customer;

import com.triobank.auth.UserStatus;
import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CustomerRepository extends JpaRepository<Customer, UUID> {

    Optional<Customer> findByUserId(UUID userId);

    boolean existsByPesel(String pesel);

    /**
     * Customers whose name, "first last" name, email, customer number or PESEL contains the pattern,
     * with their user loaded. Ordered by last name, first name, id.
     *
     * @param pattern  lower-cased {@code %text%}, where {@code %}, {@code _} and {@code !} in the text are
     *                 escaped with {@code !}; {@code %} matches everyone
     * @param statuses user statuses to include
     */
    @Query(value = """
            select c from Customer c join fetch c.user u
            where u.status in :statuses
              and (lower(c.firstName) like :pattern escape '!'
                   or lower(c.lastName) like :pattern escape '!'
                   or lower(concat(c.firstName, ' ', c.lastName)) like :pattern escape '!'
                   or u.email like :pattern escape '!'
                   or c.customerNumber like :pattern escape '!'
                   or c.pesel like :pattern escape '!')
            order by c.lastName, c.firstName, c.id""",
            countQuery = """
            select count(c) from Customer c join c.user u
            where u.status in :statuses
              and (lower(c.firstName) like :pattern escape '!'
                   or lower(c.lastName) like :pattern escape '!'
                   or lower(concat(c.firstName, ' ', c.lastName)) like :pattern escape '!'
                   or u.email like :pattern escape '!'
                   or c.customerNumber like :pattern escape '!'
                   or c.pesel like :pattern escape '!')""")
    Page<Customer> search(@Param("pattern") String pattern, @Param("statuses") Collection<UserStatus> statuses,
                          Pageable pageable);

    @Query("select c from Customer c join fetch c.user where c.id = :id")
    Optional<Customer> findWithUser(@Param("id") UUID id);

    /**
     * Loads the customer with {@code SELECT ... FOR UPDATE}, so the row stays locked until the transaction ends.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Customer c where c.id = :id")
    Optional<Customer> findByIdForUpdate(@Param("id") UUID id);

    /**
     * Takes the next 8-digit customer number from the database sequence.
     */
    @Query(value = "SELECT CAST(nextval('customer_number_seq') AS VARCHAR)", nativeQuery = true)
    String nextCustomerNumber();

}
