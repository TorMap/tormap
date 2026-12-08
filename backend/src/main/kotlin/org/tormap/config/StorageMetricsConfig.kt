package org.tormap.config

import io.micrometer.core.instrument.Gauge
import io.micrometer.core.instrument.MeterRegistry
import org.springframework.boot.micrometer.metrics.autoconfigure.MeterRegistryCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.jdbc.core.JdbcTemplate
import org.tormap.config.value.DescriptorConfig
import org.tormap.util.logger
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import kotlin.io.path.fileSize
import kotlin.io.path.isRegularFile

/**
 * Gauges for the disk space TorMap uses: the database (`tormap.database.size`) and the downloaded descriptor files
 * (`tormap.descriptors.size`), in bytes. They are read at most every [REFRESH_INTERVAL], because the registry reads
 * gauges on every export.
 */
@Configuration
class StorageMetricsConfig {
    @Bean
    fun storageMetrics(
        jdbcTemplate: JdbcTemplate,
        descriptorConfig: DescriptorConfig,
    ): MeterRegistryCustomizer<MeterRegistry> {
        val databaseSize = CachedValue(REFRESH_INTERVAL) {
            jdbcTemplate.queryForObject("SELECT pg_database_size(current_database())", Long::class.java)
        }
        val descriptorsSize = CachedValue(REFRESH_INTERVAL) {
            directorySize(Path.of(descriptorConfig.localDownloadDirectory))
        }
        return MeterRegistryCustomizer { registry ->
            Gauge.builder("tormap.database.size") { databaseSize.get() ?: Double.NaN }
                .baseUnit("bytes")
                .description("Size of the PostgreSQL database")
                .register(registry)
            Gauge.builder("tormap.descriptors.size") { descriptorsSize.get() ?: Double.NaN }
                .baseUnit("bytes")
                .description("Size of the downloaded CollecTor descriptor files")
                .register(registry)
        }
    }

    companion object {
        val REFRESH_INTERVAL: Duration = Duration.ofMinutes(10)

        fun directorySize(directory: Path): Long {
            if (!Files.isDirectory(directory)) return 0
            return Files.walk(directory).use { paths ->
                paths.filter { it.isRegularFile() }.mapToLong { path ->
                    try {
                        path.fileSize()
                    } catch (_: IOException) {
                        // Deleted while walking, e.g. a temporary download
                        0
                    }
                }.sum()
            }
        }
    }
}

/**
 * Computes a value at most once per [interval]. Returns null, and logs once per interval, if computing it failed.
 */
class CachedValue(private val interval: Duration, private val compute: () -> Long?) {
    private val logger = logger()
    private var value: Double? = null
    private var computedAt: Long = 0
    private var computed = false

    @Synchronized
    fun get(): Double? {
        val now = System.nanoTime()
        if (!computed || now - computedAt >= interval.toNanos()) {
            value = try {
                compute()?.toDouble()
            } catch (e: Exception) {
                logger.warn("Could not compute a storage metric: {}", e.message)
                null
            }
            computedAt = now
            computed = true
        }
        return value
    }
}
