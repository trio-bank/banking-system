package com.triobank.common.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Switches for features that are not available everywhere, from {@code features.*}.
 *
 * @param demoJobsEndpoint lets an admin run the interest jobs by hand; only for local development and the demo
 */
@ConfigurationProperties("features")
public record FeatureProperties(@DefaultValue("false") boolean demoJobsEndpoint) {
}
