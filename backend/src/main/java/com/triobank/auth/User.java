package com.triobank.auth;

import com.triobank.common.error.ApiException;
import com.triobank.common.error.ErrorCode;
import com.triobank.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * Someone who can log in: a customer or an admin.
 */
@Getter
@Entity
@Table(name = "users")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class User extends BaseEntity {

    @Column(nullable = false, length = 254)
    private String email;

    @Column(nullable = false, length = 100)
    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Role role;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private UserStatus status = UserStatus.ACTIVE;

    @Column(length = 255)
    private String statusReason;

    @Column(nullable = false)
    private int failedLoginAttempts;

    private Instant lockedUntil;

    private Instant lastLoginAt;

    public User(String email, String passwordHash, Role role) {
        this.email = email.toLowerCase(Locale.ROOT);
        this.passwordHash = passwordHash;
        this.role = role;
    }

    /** True while a lock after failed logins is still running. */
    public boolean isLockedAt(Instant now) {
        return status == UserStatus.LOCKED && lockedUntil != null && lockedUntil.isAfter(now);
    }

    /** A lock whose time has passed is lifted on the next login attempt. */
    void unlockIfExpired(Instant now) {
        if (status == UserStatus.LOCKED && !isLockedAt(now)) {
            activate();
        }
    }

    /**
     * Counts a wrong password and locks the user when the limit is reached.
     *
     * @return true if this attempt locked the user
     */
    boolean registerFailedLogin(Instant now, int maxAttempts, Duration lockDuration) {
        failedLoginAttempts++;
        if (failedLoginAttempts < maxAttempts) {
            return false;
        }
        status = UserStatus.LOCKED;
        lockedUntil = now.plus(lockDuration);
        return true;
    }

    /**
     * @return the time of the previous login, before it is replaced with {@code now}
     */
    Instant registerSuccessfulLogin(Instant now) {
        Instant previous = lastLoginAt;
        failedLoginAttempts = 0;
        lastLoginAt = now;
        return previous;
    }

    /**
     * Blocks the user by an admin. Works for an active user and for one locked after failed logins.
     *
     * @throws ApiException INVALID_STATE_TRANSITION if the user is already blocked or can't be blocked
     */
    void block(String reason) {
        if (status != UserStatus.ACTIVE && status != UserStatus.LOCKED) {
            throw invalidTransition("block");
        }
        status = UserStatus.BLOCKED;
        statusReason = reason;
    }

    /**
     * Lets a blocked user in again, with a clean failed-login count.
     *
     * @param reason may be null
     * @throws ApiException INVALID_STATE_TRANSITION if the user is not blocked
     */
    void unblock(String reason) {
        if (status != UserStatus.BLOCKED) {
            throw invalidTransition("unblock");
        }
        activate();
        statusReason = reason;
    }

    /**
     * Lifts a lock after failed logins before its time runs out. A lock whose time has already passed
     * still counts, because it is only lifted on the next login attempt.
     *
     * @throws ApiException INVALID_STATE_TRANSITION if the user is not locked
     */
    void unlock() {
        if (status != UserStatus.LOCKED) {
            throw invalidTransition("unlock");
        }
        activate();
    }

    private void activate() {
        status = UserStatus.ACTIVE;
        failedLoginAttempts = 0;
        lockedUntil = null;
    }

    private ApiException invalidTransition(String action) {
        return new ApiException(ErrorCode.INVALID_STATE_TRANSITION,
                "Cannot " + action + " a user with status " + status + ".");
    }

}
