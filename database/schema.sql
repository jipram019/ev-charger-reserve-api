
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";
CREATE EXTENSION IF NOT EXISTS "postgis";  -- Required for geography type

CREATE TABLE IF NOT EXISTS chargers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    location GEOGRAPHY(POINT, 4326),  -- Specify POINT geometry with SRID 4326
    status VARCHAR(50) DEFAULT 'available',
    version INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- GiST index for geography
CREATE INDEX idx_chargers_location ON chargers USING GIST (location);

CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    charger_id UUID NOT NULL REFERENCES chargers(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    booking_range TSRANGE NOT NULL,
    idempotency_key VARCHAR(255) UNIQUE NOT NULL,
    status VARCHAR(50) DEFAULT 'confirmed',
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_charger_id ON bookings(charger_id);
CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON bookings(user_id);

-- Exclusion constraint to prevent overlapping bookings
ALTER TABLE bookings 
ADD CONSTRAINT no_overlapping_bookings 
EXCLUDE USING GIST (
    charger_id WITH =,
    booking_range WITH &&
);


CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_chargers_updated_at
    BEFORE UPDATE ON chargers
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_bookings_updated_at
    BEFORE UPDATE ON bookings
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();


INSERT INTO chargers (id, name, location, status, version) 
VALUES 
    (
        '550e8400-e29b-41d4-a716-446655440001', 
        'Charger A', 
        ST_GeogFromText('POINT(110.3695 -7.7956)'), 
        'available', 
        0
    ),
    (
        '550e8400-e29b-41d4-a716-446655440002', 
        'Charger B', 
        ST_GeogFromText('POINT(110.3800 -7.8000)'),  
        'available', 
        0
    ),
    (
        '550e8400-e29b-41d4-a716-446655440003', 
        'Charger C', 
        ST_GeogFromText('POINT(110.3650 -7.7900)'),  
        'available', 
        0
    )
ON CONFLICT (id) DO NOTHING;