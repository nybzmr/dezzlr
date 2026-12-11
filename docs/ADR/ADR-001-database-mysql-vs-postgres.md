# ADR-001: MySQL 9.7 (InnoDB + SRID 4326 Spatial) vs PostgreSQL + PostGIS

- **Status**: Accepted
- **Date**: 2026-12-04
- **Context**: The brief expressed an initial preference for PostgreSQL with geospatial capabilities while explicitly encouraging critical evaluation of stack fitness. On the target development machine, PostgreSQL, PostGIS, and Docker are not installed, whereas **MySQL 9.7.1** is natively installed via Homebrew.

## Options Evaluated

1. **PostgreSQL + PostGIS**
   - Pros: Rich polygon geometry (`ST_Covers` for delivery zones), partial unique indexes, `EXCLUDE` constraints.
   - Cons: Requires installing PostgreSQL + heavy GIS native dependencies (`gdal`, `geos`, `proj`) or Docker Desktop before running locally.
2. **MySQL 9.7 (InnoDB + Native Spatial Indexes)**
   - Pros:
     - Already installed locally (`mysqld 9.7.1`), enabling an isolated project-local database (`scripts/dev-db.sh`) with zero global system modifications.
     - Full ACID InnoDB row locking (`SELECT ... FOR UPDATE`) and `FOR UPDATE SKIP LOCKED` (available since MySQL 8.0.1).
     - Native `POINT NOT NULL SRID 4326` + `SPATIAL INDEX` + `ST_MBRContains` bounding-box pre-filtering + `ST_Distance_Sphere` for exact Haversine/spherical meters.
     - Because Dezzlr is strictly **pickup-only** (Business Rule #1), we only require radius/point proximity queries—no arbitrary delivery polygon geometry.
   - Cons: No partial unique indexes (`WHERE status = 'ACTIVE'`), handled cleanly via explicit composite columns/state transitions inside transactions.

## Decision

Use **MySQL 9.7 (InnoDB)** locally via `scripts/dev-db.sh` (port `3307`) and **MySQL 8.4/9.x** in `docker-compose.yml`, paired with `mysql2/promise` and versioned SQL migrations (`apps/api/migrations/*.sql`).

## Consequences & Reversibility

- All SQL queries live inside dedicated repository/service boundaries in `apps/api`, avoiding ORM-specific dialect lock-in.
- Noticeable MySQL nuance handled explicitly in SQL helpers: MySQL `SRID 4326` defaults to `(latitude, longitude)` axis order unless specified with `'axis-order=long-lat'` or explicit `ST_PointFromText('POINT(lat lng)', 4326)`. We standardize on a tested `GeoPoint` helper and verify index usage with `EXPLAIN`.
- If future multi-polygon delivery zones are introduced, migrating repositories to PostgreSQL + PostGIS requires updating only the spatial query helper and DDL.
