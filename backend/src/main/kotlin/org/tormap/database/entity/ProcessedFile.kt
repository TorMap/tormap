package org.tormap.database.entity

import jakarta.persistence.Embeddable
import jakarta.persistence.EmbeddedId
import jakarta.persistence.Entity
import jakarta.persistence.Enumerated
import java.io.Serializable
import java.time.LocalDateTime

/**
 * This entity is used to record which descriptors files have been processed
 */
@Suppress("unused")
@Entity
class ProcessedFile(
    @EmbeddedId
    var id: DescriptorFileId,
    var lastModified: Long,
    var processedAt: LocalDateTime = LocalDateTime.now(),
)

/**
 * This represents a composite id
 */
@Embeddable
class DescriptorFileId(
    @Enumerated
    var type: DescriptorType,

    var filename: String,
) : Serializable {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is DescriptorFileId) return false

        if (type != other.type) return false
        if (filename != other.filename) return false

        return true
    }

    override fun hashCode(): Int {
        var result = type.hashCode()
        result = 31 * result + filename.hashCode()
        return result
    }
}

enum class DescriptorType {
    ARCHIVE_RELAY_CONSENSUS,
    ARCHIVE_RELAY_SERVER,
    RECENT_RELAY_CONSENSUS,
    RECENT_RELAY_SERVER,
    ARCHIVE_RELAY_EXTRA_INFO,
    RECENT_RELAY_EXTRA_INFO,
}

fun DescriptorType.isRecent() = this === DescriptorType.RECENT_RELAY_CONSENSUS ||
    this === DescriptorType.RECENT_RELAY_SERVER ||
    this === DescriptorType.RECENT_RELAY_EXTRA_INFO

fun DescriptorType.isRelayServerType() =
    this === DescriptorType.ARCHIVE_RELAY_SERVER || this === DescriptorType.RECENT_RELAY_SERVER

fun DescriptorType.isRelayConsensusType() =
    this === DescriptorType.ARCHIVE_RELAY_CONSENSUS || this === DescriptorType.RECENT_RELAY_CONSENSUS
