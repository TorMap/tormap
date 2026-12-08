package org.tormap.config

import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.logback.appender.v1_0.OpenTelemetryAppender
import org.springframework.beans.factory.InitializingBean
import org.springframework.context.annotation.Configuration

/**
 * Connects the `OpenTelemetry` appender in logback-spring.xml to Spring Boot's OpenTelemetry SDK, which sends its log
 * records to New Relic when `NEW_RELIC_INGEST_KEY` is set (see [NewRelicMetricsEnvironmentPostProcessor]).
 */
@Configuration
class OpenTelemetryLogsConfig(private val openTelemetry: OpenTelemetry) : InitializingBean {
    override fun afterPropertiesSet() {
        OpenTelemetryAppender.install(openTelemetry)
    }
}
