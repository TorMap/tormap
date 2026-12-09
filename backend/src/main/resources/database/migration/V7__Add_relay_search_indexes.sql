-- Indexes for the relay search across all months (GET /v1/search/relays, see RelaySearchRepository).

-- Nickname patterns with wildcards (ILIKE '%relay%'). pg_trgm ships with Postgres and is a trusted extension, so the
-- owner of the database can create it.
create extension if not exists pg_trgm;
create index if not exists relay_details_nickname_trgm_idx on relay_details using gin (nickname gin_trgm_ops);

-- Exact addresses and address prefixes like "192.0.2." (byte-wise range, independent of the collation)
create index if not exists relay_details_address_pattern_idx on relay_details (address varchar_pattern_ops);

create index if not exists relay_details_autonomous_system_number_idx on relay_details (autonomous_system_number);

-- The months of the relays on a page of search results, and fingerprint prefixes. Also speeds up the relay history
-- (/v1/relays/{fingerprint}/months), which skips through the unique index month by month otherwise.
create index if not exists relay_details_fingerprint_idx on relay_details (fingerprint);
