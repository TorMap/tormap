package org.tormap.util

import org.tormap.database.entity.RelayDetails

/**
 * The families found by [computeRelayFamilies].
 * @param families relays that are connected through confirmed family entries or shared family keys,
 * each family has at least two members
 * @param confirmedConnectionCount family line entries that are confirmed by the listed relay
 * @param rejectedConnectionCount family line entries that are not confirmed or invalid
 * @param relaysWithFamilyKeyCount relays with at least one family key from a family certificate
 */
class RelayFamilies(
    val families: List<List<RelayDetails>>,
    val confirmedConnectionCount: Int,
    val rejectedConnectionCount: Int,
    val relaysWithFamilyKeyCount: Int,
)

/**
 * Groups [relays] into families like Tor clients do (proposal 321). Two relays are connected if
 * - they list each other by fingerprint in their family lines ([RelayDetails.familyEntries]), or
 * - they share a family key from a verified family certificate ([RelayDetails.familyKeys]).
 *
 * Nickname entries are ignored like in Tor and Onionoo, because nicknames are not unique.
 * Connected relays form one family, also when they are only connected through other members.
 *
 * Relays are looked up by fingerprint and the families are tracked with a union-find, so this runs in time linear
 * to the number of family entries. It must not put [RelayDetails] into hash based collections, because their
 * [RelayDetails.hashCode] is constant.
 *
 * @param onInvalidEntry called for family entries that have an unsupported format
 */
fun computeRelayFamilies(
    relays: List<RelayDetails>,
    onInvalidEntry: (relay: RelayDetails, familyEntry: String) -> Unit = { _, _ -> },
): RelayFamilies {
    val declaredFamilies = relays.map { DeclaredFamily.of(it.familyEntries) }
    val indexByFingerprint = HashMap<String, Int>(relays.size * 2)
    relays.forEachIndexed { index, relay -> indexByFingerprint.putIfAbsent(relay.fingerprint, index) }
    val parents = IntArray(relays.size) { it }
    val hasMember = BooleanArray(relays.size)
    var confirmedConnectionCount = 0
    var rejectedConnectionCount = 0

    fun root(index: Int): Int {
        var root = index
        while (parents[root] != root) {
            parents[root] = parents[parents[root]]
            root = parents[root]
        }
        return root
    }

    fun connect(index: Int, otherIndex: Int) {
        parents[root(otherIndex)] = root(index)
        hasMember[otherIndex] = true
        hasMember[index] = true
    }

    relays.forEachIndexed { requestingIndex, requestingRelay ->
        declaredFamilies[requestingIndex].entries.forEach { entry ->
            when (entry) {
                is FamilyEntry.Fingerprint -> {
                    val memberIndex = indexByFingerprint[entry.fingerprint]
                    if (
                        memberIndex != null &&
                        memberIndex != requestingIndex &&
                        declaredFamilies[memberIndex].confirms(requestingRelay)
                    ) {
                        connect(requestingIndex, memberIndex)
                        confirmedConnectionCount++
                    } else {
                        rejectedConnectionCount++
                    }
                }

                is FamilyEntry.Nickname -> rejectedConnectionCount++

                is FamilyEntry.Invalid -> {
                    onInvalidEntry(requestingRelay, entry.value)
                    rejectedConnectionCount++
                }
            }
        }
    }

    val firstIndexByFamilyKey = HashMap<String, Int>()
    var relaysWithFamilyKeyCount = 0
    relays.forEachIndexed { index, relay ->
        val familyKeys = relay.familyKeys?.commaSeparatedToList()?.filter { it.isNotEmpty() } ?: emptyList()
        if (familyKeys.isNotEmpty()) relaysWithFamilyKeyCount++
        familyKeys.forEach { familyKey ->
            val firstIndex = firstIndexByFamilyKey.putIfAbsent(familyKey, index)
            if (firstIndex != null && firstIndex != index) connect(firstIndex, index)
        }
    }

    val familyIndexByRoot = HashMap<Int, Int>()
    val families = mutableListOf<MutableList<RelayDetails>>()
    relays.forEachIndexed { index, relay ->
        if (hasMember[index]) {
            val familyIndex = familyIndexByRoot.getOrPut(root(index)) {
                families.add(mutableListOf())
                families.size - 1
            }
            families[familyIndex].add(relay)
        }
    }
    return RelayFamilies(families, confirmedConnectionCount, rejectedConnectionCount, relaysWithFamilyKeyCount)
}

/**
 * Picks an ID for each of [families], so that a family keeps its ID when the families are computed again and links
 * to it keep working. A family gets the previous ID that most of its members had. If a family split, the part with
 * most of the previous members keeps the ID. All other families get a new ID from [newId].
 *
 * @param families the fingerprints of the members of each family
 * @param previousIds the previous family ID of each fingerprint that had one
 * @return the ID of each family, in the order of [families]
 */
fun stableFamilyIds(families: List<List<String>>, previousIds: Map<String, Long>, newId: () -> Long): List<Long> {
    class Candidate(val familyIndex: Int, val previousId: Long, val memberCount: Int)

    val candidates = families.flatMapIndexed { familyIndex, fingerprints ->
        fingerprints.mapNotNull { previousIds[it] }.groupingBy { it }.eachCount()
            .map { (previousId, memberCount) -> Candidate(familyIndex, previousId, memberCount) }
    }.sortedWith(compareByDescending<Candidate> { it.memberCount }.thenBy { it.previousId }.thenBy { it.familyIndex })
    val ids = arrayOfNulls<Long>(families.size)
    val usedIds = HashSet<Long>()
    candidates.forEach {
        if (ids[it.familyIndex] == null && usedIds.add(it.previousId)) ids[it.familyIndex] = it.previousId
    }
    return ids.map { it ?: newId() }
}

private sealed interface FamilyEntry {
    class Fingerprint(val fingerprint: String) : FamilyEntry
    object Nickname : FamilyEntry
    class Invalid(val value: String) : FamilyEntry
}

/**
 * The parsed family entries of a relay
 */
private class DeclaredFamily(val entries: List<FamilyEntry>) {
    private val fingerprints = entries.filterIsInstance<FamilyEntry.Fingerprint>().map { it.fingerprint }.toHashSet()

    fun confirms(allegedFamilyMember: RelayDetails) = allegedFamilyMember.fingerprint in fingerprints

    companion object {
        fun of(familyEntries: String?) = DeclaredFamily(
            familyEntries?.commaSeparatedToList()?.map {
                when {
                    familyEntryFingerprintRegex.matches(it) -> FamilyEntry.Fingerprint(it.substring(1, 41).uppercase())
                    familyEntryNicknameRegex.matches(it) -> FamilyEntry.Nickname
                    else -> FamilyEntry.Invalid(it)
                }
            } ?: emptyList(),
        )
    }
}

/**
 * A fingerprint entry like Tor accepts it: `$` and 40 hex digits in any case, optionally followed by
 * `=nickname` or `~nickname`. Old Tor versions published these forms, current ones publish only `$HEX`.
 */
private val familyEntryFingerprintRegex = Regex("^\\$[A-Fa-f0-9]{40}([=~][a-zA-Z0-9]{1,19})?$")
private val familyEntryNicknameRegex = Regex("^[a-zA-Z0-9]{1,19}$")
