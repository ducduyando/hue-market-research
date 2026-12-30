-- PostgreSQL + PostGIS Spatial Schema for Hue City Market Research GIS (2025 Boundaries)
-- CRS: WGS84 (EPSG:4326)

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Layer 1: Administrative Province Boundary (Hue City 2025)
CREATE TABLE IF NOT EXISTS provinces (
    province_code VARCHAR(10) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    name_en VARCHAR(120),
    area_km2 DOUBLE PRECISION NOT NULL,
    population INTEGER NOT NULL,
    density DOUBLE PRECISION NOT NULL,
    ward_count INTEGER NOT NULL,
    stat_year INTEGER NOT NULL DEFAULT 2025,
    decree TEXT,
    source TEXT,
    centroid_lon DOUBLE PRECISION NOT NULL,
    centroid_lat DOUBLE PRECISION NOT NULL,
    geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_provinces_geom ON provinces USING GIST (geom);

-- Layer 2: Administrative Ward / Commune Boundaries (40 units per Decree 1675/NQ-UBTVQH15)
CREATE TABLE IF NOT EXISTS wards (
    ward_code VARCHAR(16) PRIMARY KEY,
    province_code VARCHAR(10) NOT NULL REFERENCES provinces(province_code) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    short_name VARCHAR(120),
    name_en VARCHAR(150),
    unit_type VARCHAR(20) NOT NULL CHECK (unit_type IN ('Phường', 'Xã', 'Đặc khu')),
    area_km2 DOUBLE PRECISION NOT NULL CHECK (area_km2 > 0),
    population INTEGER NOT NULL CHECK (population >= 0),
    density DOUBLE PRECISION NOT NULL,
    stat_year INTEGER NOT NULL DEFAULT 2025,
    data_type VARCHAR(20) NOT NULL CHECK (data_type IN ('official', 'aggregated', 'estimated')),
    source TEXT NOT NULL,
    merged_from TEXT,
    admin_center TEXT,
    postal_code VARCHAR(20),
    gis_server_id VARCHAR(100),
    centroid_lon DOUBLE PRECISION NOT NULL,
    centroid_lat DOUBLE PRECISION NOT NULL,
    poi_count INTEGER NOT NULL DEFAULT 0,
    company_count INTEGER NOT NULL DEFAULT 0,
    road_length_km DOUBLE PRECISION NOT NULL DEFAULT 0,
    road_density_km_per_km2 DOUBLE PRECISION NOT NULL DEFAULT 0,
    companies_per_km2 DOUBLE PRECISION NOT NULL DEFAULT 0,
    companies_per_1k_pop DOUBLE PRECISION NOT NULL DEFAULT 0,
    pois_per_1k_pop DOUBLE PRECISION NOT NULL DEFAULT 0,
    geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wards_geom ON wards USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_wards_unit_type ON wards (unit_type);
CREATE INDEX IF NOT EXISTS idx_wards_name_trgm ON wards USING GIN (name gin_trgm_ops);

-- Layer 5: Population Distribution Table (linked 1:1 with wards for official demographic records)
CREATE TABLE IF NOT EXISTS population_stats (
    ward_code VARCHAR(16) PRIMARY KEY REFERENCES wards(ward_code) ON DELETE CASCADE,
    ward_name VARCHAR(150) NOT NULL,
    unit_type VARCHAR(20) NOT NULL,
    population INTEGER NOT NULL,
    area_km2 DOUBLE PRECISION NOT NULL,
    density DOUBLE PRECISION NOT NULL,
    stat_year INTEGER NOT NULL DEFAULT 2025,
    data_type VARCHAR(20) NOT NULL CHECK (data_type IN ('official', 'aggregated', 'estimated')),
    source TEXT NOT NULL
);

-- Layer 3: Road Network
CREATE TABLE IF NOT EXISTS roads (
    road_id VARCHAR(32) PRIMARY KEY,
    osm_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    ref VARCHAR(64),
    highway_raw VARCHAR(40) NOT NULL,
    road_class VARCHAR(32) NOT NULL CHECK (
        road_class IN ('expressway', 'national', 'provincial', 'main', 'residential', 'internal', 'alley')
    ),
    road_class_vi VARCHAR(64) NOT NULL,
    length_m DOUBLE PRECISION NOT NULL,
    length_km DOUBLE PRECISION NOT NULL,
    surface VARCHAR(64),
    oneway VARCHAR(16),
    source TEXT NOT NULL,
    geom GEOMETRY(MultiLineString, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_roads_geom ON roads USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_roads_class ON roads (road_class);

-- Layer 4: Points of Interest (POI)
CREATE TABLE IF NOT EXISTS pois (
    id VARCHAR(64) PRIMARY KEY,
    osm_id BIGINT,
    osm_type VARCHAR(16),
    name VARCHAR(255) NOT NULL,
    category VARCHAR(40) NOT NULL,
    category_vi VARCHAR(100) NOT NULL,
    subcategory VARCHAR(64),
    address TEXT,
    phone VARCHAR(80),
    website TEXT,
    opening_hours TEXT,
    lon DOUBLE PRECISION NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    ward_code VARCHAR(16) NOT NULL REFERENCES wards(ward_code),
    ward_name VARCHAR(150) NOT NULL,
    source TEXT NOT NULL,
    geom GEOMETRY(Point, 4326) NOT NULL
);

ALTER TABLE pois ALTER COLUMN id TYPE VARCHAR(64);
ALTER TABLE pois ALTER COLUMN osm_id DROP NOT NULL;
ALTER TABLE pois ADD COLUMN IF NOT EXISTS source_ref TEXT;
ALTER TABLE pois ALTER COLUMN osm_type DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pois_geom ON pois USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_pois_category ON pois (category);
CREATE INDEX IF NOT EXISTS idx_pois_ward_code ON pois (ward_code);
CREATE INDEX IF NOT EXISTS idx_pois_name_trgm ON pois USING GIN (name gin_trgm_ops);

-- Layer 6: Companies / Commercial Enterprises
CREATE TABLE IF NOT EXISTS companies (
    id VARCHAR(32) PRIMARY KEY,
    osm_id BIGINT NOT NULL,
    osm_type VARCHAR(16) NOT NULL,
    tax_code VARCHAR(32),
    name VARCHAR(255) NOT NULL,
    industry VARCHAR(120) NOT NULL,
    address TEXT,
    phone VARCHAR(80),
    website TEXT,
    status VARCHAR(80) NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    ward_code VARCHAR(16) NOT NULL REFERENCES wards(ward_code),
    ward_name VARCHAR(150) NOT NULL,
    geocode_method VARCHAR(40) NOT NULL,
    geocode_accuracy VARCHAR(20) NOT NULL,
    source TEXT NOT NULL,
    geom GEOMETRY(Point, 4326) NOT NULL
);

ALTER TABLE companies ADD COLUMN IF NOT EXISTS osm_type VARCHAR(16);

CREATE INDEX IF NOT EXISTS idx_companies_geom ON companies USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_companies_industry ON companies (industry);
CREATE INDEX IF NOT EXISTS idx_companies_ward_code ON companies (ward_code);
CREATE INDEX IF NOT EXISTS idx_companies_name_trgm ON companies USING GIN (name gin_trgm_ops);
