package org.tormap.config

import ch.qos.logback.classic.LoggerContext
import ch.qos.logback.classic.joran.JoranConfigurator
import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import java.nio.file.Files

class LogbackConfigTest :
    StringSpec({
        fun configuredContext() = LoggerContext().apply {
            putProperty("LOG_DIR", Files.createTempDirectory("logback-test").toString())
            JoranConfigurator().also { it.context = this }
                .doConfigure(javaClass.getResource("/logback-spring.xml")!!)
        }

        "WARN logs of rejected requests, which carry the request's values, are not exported to New Relic" {
            val context = configuredContext()
            try {
                val logger = context.getLogger(
                    "org.springframework.web.servlet.mvc.support.DefaultHandlerExceptionResolver",
                )
                logger.isAdditive shouldBe false
                logger.getAppender("OpenTelemetry").shouldBeNull()
                logger.getAppender("RollingFile").shouldNotBeNull()
                logger.getAppender("Console").shouldNotBeNull()
            } finally {
                context.stop()
            }
        }

        "WARN logs of TorMap itself are still exported" {
            val context = configuredContext()
            try {
                context.getLogger("org.tormap").getAppender("OpenTelemetry").shouldNotBeNull()
                context.getLogger("ROOT").getAppender("OpenTelemetry").shouldNotBeNull()
            } finally {
                context.stop()
            }
        }
    })
