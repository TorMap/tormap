package org.tormap.service

import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import org.tormap.config.value.DescriptorConfig
import org.tormap.database.entity.DescriptorType
import java.util.concurrent.TimeUnit

/**
 * This scheduler sets reoccurring events to collect and process data about Tor relays.
 * The jobs run in parallel on the scheduler's thread pool (spring.task.scheduling.pool.size, one thread per job).
 * Don't make the jobs @Async: fixedDelay then counts from the async hand-off instead of the end of a run,
 * and a run that takes longer than its delay (e.g. a full archive import) gets a second, overlapping run.
 */
@Service
class SchedulingService(
    private val descriptorConfig: DescriptorConfig,
    private val descriptorCoordinationService: DescriptorCoordinationService,
    private val relayDetailsUpdateService: RelayDetailsUpdateService,
    private val descriptorFileService: DescriptorFileService,
    private val countryUsageService: CountryUsageService,
    private val relayEventService: RelayEventService,
    private val relayTrafficImportService: RelayTrafficImportService,
) {
    /**
     * The most recent 3 days of descriptors equals about 175 MB.
     * Takes ~20 min to process.
     */
    @Scheduled(fixedDelay = 1, timeUnit = TimeUnit.HOURS)
    fun recentConsensousDescriptors() = descriptorCoordinationService.collectAndProcessDescriptors(
        descriptorConfig.recentRelayConsensuses,
        DescriptorType.RECENT_RELAY_CONSENSUS,
    )

    /**
     * The most recent 3 days of descriptors equals about 150 MB.
     * Takes ~20 min to process after download.
     */
    @Scheduled(fixedDelay = 1, timeUnit = TimeUnit.HOURS)
    fun recentServerDescriptors() = descriptorCoordinationService.collectAndProcessDescriptors(
        descriptorConfig.recentRelayServers,
        DescriptorType.RECENT_RELAY_SERVER,
    )

    /**
     * The years 2007 - 2021 equal about 3 GB in size.
     * Takes ~12 hours to process after download.
     */
    @Scheduled(fixedDelay = 12, timeUnit = TimeUnit.HOURS)
    fun archiveRelayConsensuses() = descriptorCoordinationService.collectAndProcessDescriptors(
        descriptorConfig.archiveRelayConsensuses,
        DescriptorType.ARCHIVE_RELAY_CONSENSUS,
    )

    /**
     * The years 2005 - 2021 equal about 30 GB in size.
     * Takes ~10 hours to process after download.
     */
    @Scheduled(fixedDelay = 12, timeUnit = TimeUnit.HOURS)
    fun archiveRelayServers() = descriptorCoordinationService.collectAndProcessDescriptors(
        descriptorConfig.archiveRelayServers,
        DescriptorType.ARCHIVE_RELAY_SERVER,
    )

    /**
     * The extra-info descriptors of the most recent 3 days, about 150 MB. Only the traffic per relay and day is stored.
     */
    @Scheduled(fixedDelay = 1, timeUnit = TimeUnit.HOURS)
    fun recentRelayTraffic() = relayTrafficImportService.importRecent()

    /**
     * The extra-info archives of all years are about 50 GB. Each month is downloaded, imported (about 2–3 min) and
     * deleted, newest first. The first run takes several hours, later runs only fetch the archive of the current month.
     */
    @Scheduled(fixedDelay = 12, timeUnit = TimeUnit.HOURS)
    fun archiveRelayTraffic() = relayTrafficImportService.importArchives()

    /**
     * The first run downloads the complete history from Tor Metrics (~40 MB), later runs only the latest days.
     * Tor Metrics publishes new estimates once a day.
     */
    @Scheduled(fixedDelay = 12, timeUnit = TimeUnit.HOURS)
    fun refreshCountryUsage() {
        countryUsageService.refresh()
    }

    /**
     * The curated list of events in the repository and the Tor Metrics timeline, both small.
     */
    @Scheduled(fixedDelay = 1, timeUnit = TimeUnit.DAYS)
    fun refreshRelayEvents() = relayEventService.refresh()

    @Scheduled(fixedDelay = 1, initialDelay = 1, timeUnit = TimeUnit.DAYS)
    fun updateRelayFamilies() = relayDetailsUpdateService.computeAllMissingFamiliesAndEvictCache()

    @Scheduled(fixedDelay = 1, initialDelay = 1, timeUnit = TimeUnit.DAYS)
    fun updateRelayAutonomousSystems() = relayDetailsUpdateService.lookupAllMissingAutonomousSystems()

    @Scheduled(fixedDelayString = "P1D", initialDelay = DAYS_TO_KEEP_RECENT_FILES, timeUnit = TimeUnit.DAYS)
    fun deleteRecentFileReference() = descriptorFileService.deleteRecentFileReferences()
}
