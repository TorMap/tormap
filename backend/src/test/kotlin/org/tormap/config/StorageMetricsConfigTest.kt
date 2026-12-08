package org.tormap.config

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import java.nio.file.Files
import java.time.Duration
import kotlin.io.path.createDirectories
import kotlin.io.path.writeBytes

class StorageMetricsConfigTest :
    StringSpec({
        "directorySize sums the files in all subdirectories" {
            val directory = Files.createTempDirectory("descriptors")
            directory.resolve("a.tar.xz").writeBytes(ByteArray(100))
            directory.resolve("recent/consensuses").createDirectories().resolve("b").writeBytes(ByteArray(23))

            StorageMetricsConfig.directorySize(directory) shouldBe 123
            StorageMetricsConfig.directorySize(directory.resolve("missing")) shouldBe 0
        }

        "CachedValue computes at most once per interval and survives failures" {
            var calls = 0
            val cached = CachedValue(Duration.ofHours(1)) { ++calls * 10L }
            cached.get() shouldBe 10.0
            cached.get() shouldBe 10.0
            calls shouldBe 1

            val failing = CachedValue(Duration.ZERO) { error("database down") }
            failing.get() shouldBe null
        }
    })
