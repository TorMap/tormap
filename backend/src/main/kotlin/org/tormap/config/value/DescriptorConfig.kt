package org.tormap.config.value

import org.springframework.boot.context.properties.ConfigurationProperties

@ConfigurationProperties("descriptor")
data class DescriptorConfig(
    /**
     * The base url to download descriptors from
     */
    val apiBaseURL: String,

    /**
     * The local directory in which downloaded descriptors will be saved
     */
    val localDownloadDirectory: String,

    /**
     * The sub path to download historic (starting 2007-10) relay consensus descriptors from
     */
    val archiveRelayConsensuses: String,

    /**
     * The sub path to download historic (starting 2005-12) relay server descriptors from
     */
    val archiveRelayServers: String,

    /**
     * The sub path to download recent relay consensus descriptors from
     */
    val recentRelayConsensuses: String,

    /**
     * The sub path to download recent relay server descriptors from
     */
    val recentRelayServers: String,

    /**
     * The sub path to download historic (starting 2007-08) relay extra-info descriptors from. Each monthly archive is
     * deleted once its traffic is stored, the archives of all years together are about 50 GB.
     */
    val archiveRelayExtraInfos: String = "/archive/relay-descriptors/extra-infos/",

    /**
     * The sub path to download recent relay extra-info descriptors from
     */
    val recentRelayExtraInfos: String = "/recent/relay-descriptors/extra-infos/",

    /**
     * The first month (like 2020-01) of extra-info archives to import traffic from. Empty imports all months.
     */
    val archiveRelayExtraInfosFromMonth: String = "",
)
