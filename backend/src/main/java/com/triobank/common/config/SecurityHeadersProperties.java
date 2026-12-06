package com.triobank.common.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Response headers that depend on the environment, from {@code security.headers.*}.
 *
 * @param hsts send {@code Strict-Transport-Security}; only where the API is always reached over HTTPS
 */
@ConfigurationProperties("security.headers")
public record SecurityHeadersProperties(@DefaultValue("false") boolean hsts) {
}
