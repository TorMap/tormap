package org.tormap.config

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.doubles.shouldBeGreaterThan
import io.kotest.matchers.maps.shouldContain
import io.kotest.matchers.maps.shouldContainKey
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import io.micrometer.registry.otlp.OtlpConfig
import io.micrometer.registry.otlp.OtlpMeterRegistry
import io.opentelemetry.exporter.otlp.http.logs.OtlpHttpLogRecordExporter
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.ApplicationContext
import org.springframework.core.env.ConfigurableEnvironment
import org.springframework.test.context.ActiveProfiles

// Point the export at a closed local port so tests never send metrics to New Relic
@SpringBootTest(
    properties = [
        "NEW_RELIC_INGEST_KEY=test-key",
        "management.otlp.metrics.export.url=http://127.0.0.1:9/v1/metrics",
        "management.opentelemetry.logging.export.otlp.endpoint=http://127.0.0.1:9/v1/logs",
    ],
)
@ActiveProfiles("test")
class NewRelicMetricsEnabledTest(private val context: ApplicationContext) :
    StringSpec({
        "OTLP registry is created when NEW_RELIC_INGEST_KEY is set" {
            context.getBeansOfType(OtlpMeterRegistry::class.java).size shouldBe 1
        }

        "OTLP export carries the configured resource attributes" {
            val attributes = context.getBean(OtlpConfig::class.java).resourceAttributes()
            attributes shouldContain ("service.name" to "TorMap")
            attributes shouldContainKey "host.name"
        }

        "WARN and ERROR logs are exported via OTLP" {
            context.getBeansOfType(OtlpHttpLogRecordExporter::class.java).size shouldBe 1
            val newRelicLogs = (context.environment as ConfigurableEnvironment).propertySources.get("newRelicLogs")
            newRelicLogs.shouldNotBeNull().getProperty("management.opentelemetry.logging.export.otlp.endpoint") shouldBe
                NewRelicMetricsEnvironmentPostProcessor.LOGS_ENDPOINT
        }

        "OTLP export leaves out repository invocations and has the storage gauges" {
            val registry = context.getBean(OtlpMeterRegistry::class.java)
            registry.find("spring.data.repository.invocations").meters().size shouldBe 0
            registry.find("tormap.database.size").gauge().shouldNotBeNull().value() shouldBeGreaterThan 0.0
            registry.find("tormap.descriptors.size").gauge().shouldNotBeNull()
        }
    })

@SpringBootTest
@ActiveProfiles("test")
class NewRelicMetricsDisabledTest(private val context: ApplicationContext) :
    StringSpec({
        "no OTLP registry without NEW_RELIC_INGEST_KEY" {
            context.getBeansOfType(OtlpMeterRegistry::class.java).size shouldBe 0
            context.getBeansOfType(OtlpHttpLogRecordExporter::class.java).size shouldBe 0
        }
    })
