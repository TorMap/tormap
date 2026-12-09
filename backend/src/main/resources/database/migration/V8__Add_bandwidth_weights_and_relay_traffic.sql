-- The bandwidth-weights line of the first consensus of a day (e.g. "Wbd=0 Wbe=0 ... Wmg=4101"), which clients use with
-- the consensus weights to pick guard, middle and exit relays (dir-spec 3.8.3). Old consensuses have no such line.
create table if not exists consensus_bandwidth_weights
(
    day     date not null primary key,
    weights text not null
);

-- Bytes a relay read and wrote on a day (UTC), summed from the read-history and write-history lines of its extra-info
-- descriptors (see DailyTrafficAggregator).
create table if not exists relay_traffic
(
    day           date     not null,
    fingerprint   char(40) not null,
    read_bytes    bigint   not null,
    written_bytes bigint   not null,
    primary key (day, fingerprint)
);

-- The bandwidth weights of past days are read from the stored consensuses: marking all consensus files
-- (ARCHIVE_RELAY_CONSENSUS = 0, RECENT_RELAY_CONSENSUS = 2) as unprocessed makes the backend read them once more. Relay
-- locations that exist are kept, so this mostly costs parsing time (several hours, like V4).
delete from processed_file where type in (0, 2);
