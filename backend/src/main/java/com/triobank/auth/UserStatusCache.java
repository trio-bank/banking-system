package com.triobank.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Answers "may this token's user still use the API?" on every request without a database query each time.
 * A blocked or deleted user is turned away; a locked one is not, because locking only stops new logins.
 * Each answer is reused for a short time, so a block reaches existing tokens within that time,
 * or at once when the blocking code calls {@link #evict(UUID)}.
 */
@Service
public class UserStatusCache {

    private final UserRepository users;
    private final Clock clock;
    private final Duration ttl;
    private final Map<UUID, Entry> entries = new ConcurrentHashMap<>();

    public UserStatusCache(UserRepository users, Clock clock, UserStatusCheckProperties properties) {
        this.users = users;
        this.clock = clock;
        this.ttl = properties.ttl();
    }

    @Transactional(readOnly = true)
    public boolean isAllowed(UUID userId) {
        Instant now = clock.instant();
        Entry cached = entries.get(userId);
        if (cached != null && cached.isFresh(now, ttl)) {
            return cached.allowed();
        }
        boolean allowed = users.findStatusById(userId)
                .map(status -> status != UserStatus.BLOCKED)
                .orElse(false);
        entries.put(userId, new Entry(allowed, now));
        return allowed;
    }

    /** Forgets the remembered status, so the next request reads it again. Call after blocking or unblocking. */
    public void evict(UUID userId) {
        entries.remove(userId);
    }

    private record Entry(boolean allowed, Instant checkedAt) {

        // an entry from the "future" means the clock was moved back; don't trust it
        boolean isFresh(Instant now, Duration ttl) {
            return !checkedAt.isAfter(now) && now.isBefore(checkedAt.plus(ttl));
        }

    }

}
