package com.triobank.auth;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * How long a user's status is remembered between token checks, from {@code security.status-check.*}.
 * A blocked user keeps access for at most this long, so it is capped at 30 seconds.
 *
 * @param ttl how long one status lookup is reused
 */
@ConfigurationProperties("security.status-check")
public record UserStatusCheckProperties(@DefaultValue("PT30S") Duration ttl) {

    static final Duration MAX_TTL = Duration.ofSeconds(30);

    public UserStatusCheckProperties {
        if (ttl.isNegative() || ttl.isZero()) {
            throw new IllegalArgumentException("security.status-check.ttl must be positive");
        }
        if (ttl.compareTo(MAX_TTL) > 0) {
            throw new IllegalArgumentException("security.status-check.ttl must not be longer than " + MAX_TTL);
        }
    }

}
