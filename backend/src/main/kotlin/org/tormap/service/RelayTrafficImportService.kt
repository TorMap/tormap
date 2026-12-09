package org.tormap.service

import io.micrometer.core.instrument.Metrics
import org.springframework.stereotype.Service
import org.tormap.config.value.DescriptorConfig
import org.tormap.database.entity.DescriptorType
import org.tormap.database.repository.ProcessedFileRepository
import org.tormap.database.repository.RelayTrafficRepository
import org.tormap.util.DailyTrafficAggregator
import org.tormap.util.logger
import org.torproject.descriptor.Descriptor
import org.torproject.descriptor.RelayExtraInfoDescriptor
import org.torproject.descriptor.UnparseableDescriptor
import org.torproject.descriptor.impl.DescriptorReaderImpl
import org.torproject.descriptor.index.DescriptorIndexCollector
import org.torproject.descriptor.index.FileNode
import org.torproject.descriptor.index.IndexNode
import java.io.File
import java.nio.file.Files

/**
 * Imports the traffic of relays (bytes read and written per day) from the extra-info descriptors on CollecTor.
 *
 * The monthly archives (about 50 GB for all years) are fetched, imported and deleted one by one, newest first, so at
 * most one archive is on disk. Only the daily sums per relay are stored (see [DailyTrafficAggregator]). The recent
 * descriptors (last 3 days) are kept on disk like the other recent descriptors.
 */
@Service
class RelayTrafficImportService(
    private val descriptorConfig: DescriptorConfig,
    private val descriptorFileService: DescriptorFileService,
    private val processedFileRepository: ProcessedFileRepository,
    private val relayTrafficRepository: RelayTrafficRepository,
) {
    private val logger = logger()
    private val descriptorCollector = DescriptorIndexCollector()
    private val localDirectory get() = File(descriptorConfig.localDownloadDirectory)

    fun importArchives() {
        try {
            val index = IndexNode.fetchIndex(indexUrl())
            val processed = processedFileRepository.findAllById_TypeEquals(DescriptorType.ARCHIVE_RELAY_EXTRA_INFO)
                .associate { it.id.filename to it.lastModified }
            val pending = archivesToImport(
                index.retrieveFilesIn(descriptorConfig.archiveRelayExtraInfos),
                processed,
                descriptorConfig.archiveRelayExtraInfosFromMonth,
            )
            logger.info("... Importing relay traffic from {} extra-info archives", pending.size)
            pending.forEach { (path, fileNode) ->
                // One failing archive must not keep the older ones from being imported
                try {
                    importArchive(index.path, path, fileNode)
                } catch (exception: Exception) {
                    logger.error(
                        "Could not import relay traffic from {}, trying again in the next run! {}",
                        path,
                        exception.message,
                    )
                }
            }
            logger.info("Finished importing relay traffic from extra-info archives")
        } catch (exception: Exception) {
            logger.error("Could not import relay traffic from extra-info archives! {}", exception.message)
        }
    }

    private fun importArchive(baseUrl: String, path: String, fileNode: FileNode) {
        val file = File(localDirectory, path)
        try {
            Files.deleteIfExists(file.toPath())
            descriptorCollector.fetchRemoteFiles(
                baseUrl,
                sortedMapOf(path to fileNode),
                0L,
                localDirectory,
                sortedMapOf(),
            )
            if (!file.isFile) {
                logger.warn("Could not download {}, trying again in the next run", path)
                return
            }
            val start = System.nanoTime()
            val rows = importFile(file, DescriptorType.ARCHIVE_RELAY_EXTRA_INFO)
            descriptorFileService.saveProcessedFileReference(file, DescriptorType.ARCHIVE_RELAY_EXTRA_INFO)
            logger.info(
                "Finished {}: {} relay days in {} s",
                file.name,
                rows,
                (System.nanoTime() - start) / 1_000_000_000,
            )
        } finally {
            Files.deleteIfExists(file.toPath())
        }
    }

    fun importRecent() {
        try {
            val apiPath = descriptorConfig.recentRelayExtraInfos
            descriptorCollector.collectDescriptors(
                descriptorConfig.apiBaseURL,
                arrayOf(apiPath),
                0L,
                localDirectory,
                true,
            )
            val directory = File(localDirectory, apiPath)
            val excluded = processedFileRepository.findAllById_TypeEquals(DescriptorType.RECENT_RELAY_EXTRA_INFO)
                .associate { directory.absolutePath + File.separator + it.id.filename to it.lastModified }
            val files = mutableSetOf<File>()
            val descriptors = readDescriptors(directory, excluded).onEach { files.add(it.descriptorFile) }
            val rows = importDescriptors(descriptors, DescriptorType.RECENT_RELAY_EXTRA_INFO)
            files.forEach {
                descriptorFileService.saveProcessedFileReference(it, DescriptorType.RECENT_RELAY_EXTRA_INFO)
            }
            logger.info(
                "Finished importing relay traffic from {} recent extra-info files: {} relay days",
                files.size,
                rows,
            )
        } catch (exception: Exception) {
            logger.error("Could not import relay traffic from recent extra-info descriptors! {}", exception.message)
        }
    }

    /** Imports the traffic of the extra-info descriptors in [file] (plain or a tarball). Returns the relay days. */
    fun importFile(file: File, type: DescriptorType): Int = importDescriptors(readDescriptors(file, emptyMap()), type)

    private fun readDescriptors(file: File, excluded: Map<String, Long>): Sequence<Descriptor> {
        val reader = DescriptorReaderImpl()
        reader.excludedFiles = excluded.toSortedMap()
        // 1 extra-info descriptor < 10 KB in heap => 400 descriptors < 4 MB
        reader.setMaxDescriptorsInQueue(400)
        return reader.readDescriptors(file).asSequence()
    }

    /** Sums the traffic of the [descriptors] per relay and day and stores it. Returns the number of relay days. */
    private fun importDescriptors(descriptors: Sequence<Descriptor>, type: DescriptorType): Int {
        val aggregator = DailyTrafficAggregator()
        var processed = 0L
        descriptors.forEach { descriptor ->
            when (descriptor) {
                is RelayExtraInfoDescriptor -> {
                    aggregator.add(
                        descriptor.fingerprint,
                        descriptor.publishedMillis,
                        descriptor.readHistory,
                        descriptor.writeHistory,
                    )
                    processed++
                }

                is UnparseableDescriptor -> logger.debug(
                    "Unparsable descriptor in file {}: {}",
                    descriptor.descriptorFile.name,
                    descriptor.descriptorParseException.message,
                )

                else -> {}
            }
        }
        Metrics.counter("tormap.descriptors.processed", "type", type.name, "outcome", "success").increment(
            processed.toDouble(),
        )
        val rows = aggregator.result()
        relayTrafficRepository.upsertAll(rows)
        return rows.size
    }

    private fun indexUrl() = descriptorConfig.apiBaseURL.trimEnd('/') + "/index/index.json"

    companion object {
        private val ARCHIVE_MONTH = Regex("""extra-infos-(\d{4}-\d{2})\.tar\.xz""")

        /**
         * The archives that are not imported yet or changed since, newest first. Archives before [fromMonth] (like
         * 2020-01, empty for all) and files that are no monthly archive are skipped.
         * @param processed the last modified time of imported archives by file name
         */
        fun archivesToImport(
            remoteFiles: Map<String, FileNode>,
            processed: Map<String, Long>,
            fromMonth: String,
        ): List<Pair<String, FileNode>> = remoteFiles.entries
            .mapNotNull { (path, fileNode) ->
                val month = ARCHIVE_MONTH.matchEntire(fileNode.path)?.groupValues?.get(1) ?: return@mapNotNull null
                if (fromMonth.isNotEmpty() && month < fromMonth) return@mapNotNull null
                if (processed[fileNode.path] == fileNode.lastModifiedMillis()) return@mapNotNull null
                Triple(month, path, fileNode)
            }
            .sortedByDescending { it.first }
            .map { it.second to it.third }
    }
}
