package com.triobank.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.triobank.MutableClock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class UserStatusCacheTest {

    private static final UUID USER_ID = UUID.randomUUID();
    private static final Duration TTL = Duration.ofSeconds(30);

    @Mock
    private UserRepository users;

    private final MutableClock clock = new MutableClock();

    private UserStatusCache cache;

    @BeforeEach
    void setUp() {
        cache = new UserStatusCache(users, clock, new UserStatusCheckProperties(TTL));
    }

    @Test
    void activeAndLockedUsersAreAllowed() {
        for (UserStatus status : new UserStatus[] {UserStatus.ACTIVE, UserStatus.LOCKED}) {
            UUID id = UUID.randomUUID();
            when(users.findStatusById(id)).thenReturn(Optional.of(status));
            assertThat(cache.isAllowed(id)).as(status.name()).isTrue();
        }
    }

    @Test
    void blockedUserIsRejected() {
        when(users.findStatusById(USER_ID)).thenReturn(Optional.of(UserStatus.BLOCKED));

        assertThat(cache.isAllowed(USER_ID)).isFalse();
    }

    @Test
    void unknownUserIsRejected() {
        when(users.findStatusById(USER_ID)).thenReturn(Optional.empty());

        assertThat(cache.isAllowed(USER_ID)).isFalse();
    }

    @Test
    void cacheHitDoesNotQueryTheRepository() {
        when(users.findStatusById(USER_ID)).thenReturn(Optional.of(UserStatus.ACTIVE));

        cache.isAllowed(USER_ID);
        clock.advance(TTL.minusSeconds(1));
        boolean allowed = cache.isAllowed(USER_ID);

        assertThat(allowed).isTrue();
        verify(users, times(1)).findStatusById(USER_ID);
    }

    @Test
    void unknownUserIsRememberedToo() {
        when(users.findStatusById(USER_ID)).thenReturn(Optional.empty());

        cache.isAllowed(USER_ID);
        cache.isAllowed(USER_ID);

        verify(users, times(1)).findStatusById(USER_ID);
    }

    @Test
    void statusIsReadAgainAfterTtl() {
        when(users.findStatusById(USER_ID))
                .thenReturn(Optional.of(UserStatus.ACTIVE), Optional.of(UserStatus.BLOCKED));

        assertThat(cache.isAllowed(USER_ID)).isTrue();
        clock.advance(TTL);

        assertThat(cache.isAllowed(USER_ID)).isFalse();
        verify(users, times(2)).findStatusById(USER_ID);
    }

    @Test
    void evictMakesTheNextCallReadTheStatus() {
        when(users.findStatusById(USER_ID))
                .thenReturn(Optional.of(UserStatus.BLOCKED), Optional.of(UserStatus.ACTIVE));

        assertThat(cache.isAllowed(USER_ID)).isFalse();
        cache.evict(USER_ID);

        assertThat(cache.isAllowed(USER_ID)).isTrue();
        verify(users, times(2)).findStatusById(USER_ID);
    }

    @Test
    void evictTouchesOnlyThatUser() {
        UUID other = UUID.randomUUID();
        when(users.findStatusById(USER_ID)).thenReturn(Optional.of(UserStatus.ACTIVE));
        when(users.findStatusById(other)).thenReturn(Optional.of(UserStatus.ACTIVE));
        cache.isAllowed(USER_ID);
        cache.isAllowed(other);

        cache.evict(other);
        cache.isAllowed(USER_ID);

        verify(users, times(1)).findStatusById(USER_ID);
    }

    @Test
    void entryFromBeforeAClockMoveBackIsNotTrusted() {
        when(users.findStatusById(USER_ID))
                .thenReturn(Optional.of(UserStatus.ACTIVE), Optional.of(UserStatus.BLOCKED));
        clock.advance(Duration.ofHours(1));
        cache.isAllowed(USER_ID);

        clock.reset();

        assertThat(cache.isAllowed(USER_ID)).isFalse();
    }

    @Test
    void ttlLongerThan30SecondsIsRejected() {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new UserStatusCheckProperties(Duration.ofSeconds(31)));
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new UserStatusCheckProperties(Duration.ZERO));
    }

}
