package com.triobank.auth.jwt;

import com.triobank.auth.UserStatusCache;
import java.util.UUID;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2ErrorCodes;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Rejects a valid token whose user was blocked or no longer exists, so blocking works before the token expires.
 * A rejected token gets the same 401 as an expired one.
 */
class ActiveUserValidator implements OAuth2TokenValidator<Jwt> {

    private static final OAuth2TokenValidatorResult INACTIVE = OAuth2TokenValidatorResult.failure(
            new OAuth2Error(OAuth2ErrorCodes.INVALID_TOKEN, "The token's user is not active", null));

    private final UserStatusCache statuses;

    ActiveUserValidator(UserStatusCache statuses) {
        this.statuses = statuses;
    }

    @Override
    public OAuth2TokenValidatorResult validate(Jwt token) {
        UUID userId;
        try {
            userId = UUID.fromString(token.getSubject());
        } catch (IllegalArgumentException | NullPointerException e) {
            return INACTIVE;
        }
        return statuses.isAllowed(userId) ? OAuth2TokenValidatorResult.success() : INACTIVE;
    }

}
