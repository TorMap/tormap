package org.tormap.service

import io.kotest.core.spec.style.StringSpec
import io.kotest.matchers.shouldBe
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles
import org.tormap.database.entity.DescriptorType
import org.tormap.database.repository.RelayTrafficRepository
import org.torproject.descriptor.index.FileNode
import java.io.File
import java.time.LocalDate

@SpringBootTest
@ActiveProfiles("test")
class RelayTrafficImportServiceTest(
    private val relayTrafficImportService: RelayTrafficImportService,
    private val relayTrafficRepository: RelayTrafficRepository,
    private val jdbcTemplate: JdbcTemplate,
) : StringSpec({
    beforeEach {
        jdbcTemplate.update("DELETE FROM relay_traffic")
    }

    "imports the traffic of a file of extra-info descriptors" {
        val file = File(javaClass.getResource("/descriptors/extra-infos-overlapping.txt")!!.toURI())
        relayTrafficImportService.importFile(file, DescriptorType.RECENT_RELAY_EXTRA_INFO) shouldBe 5
        val day = relayTrafficRepository.findAllByDay(LocalDate.of(2024, 3, 5))
        day.map { Triple(it.fingerprint.first(), it.readBytes, it.writtenBytes) } shouldBe
            listOf(Triple('A', 290L, 300L), Triple('B', 10L, 100L))
    }

    "importing the same file again changes nothing" {
        val file = File(javaClass.getResource("/descriptors/extra-infos-overlapping.txt")!!.toURI())
        relayTrafficImportService.importFile(file, DescriptorType.RECENT_RELAY_EXTRA_INFO)
        relayTrafficImportService.importFile(file, DescriptorType.RECENT_RELAY_EXTRA_INFO)
        relayTrafficRepository.findAllByDay(LocalDate.of(2024, 3, 5)).map { it.writtenBytes } shouldBe
            listOf(300L, 100L)
    }

    "selects the monthly archives that are new or changed, newest first" {
        fun node(name: String) = FileNode(name, 1, "2024-04-01 00:00")
        val remote = listOf(
            "extra-infos-2024-01.tar.xz",
            "extra-infos-2024-02.tar.xz",
            "extra-infos-2024-03.tar.xz",
            "extra-infos-2019-12.tar.xz",
            "index.html",
        ).associate { "archive/relay-descriptors/extra-infos/$it" to node(it) }
        val processed = mapOf(
            "extra-infos-2024-01.tar.xz" to node("x").lastModifiedMillis(),
            "extra-infos-2024-02.tar.xz" to 1L,
        )
        RelayTrafficImportService.archivesToImport(remote, processed, "2020-01").map { it.second.path } shouldBe
            listOf("extra-infos-2024-03.tar.xz", "extra-infos-2024-02.tar.xz")
        RelayTrafficImportService.archivesToImport(remote, processed, "").map { it.second.path } shouldBe
            listOf("extra-infos-2024-03.tar.xz", "extra-infos-2024-02.tar.xz", "extra-infos-2019-12.tar.xz")
    }
})
