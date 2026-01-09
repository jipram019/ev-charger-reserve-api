CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enable btree_gist extension for UUID support in GiST indexes
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- Chargers table
CREATE TABLE IF NOT EXISTS chargers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    location VARCHAR(500),
    status VARCHAR(50) DEFAULT 'available',
    version INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Bookings table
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

-- Create index on charger_id for faster lookups
CREATE INDEX IF NOT EXISTS idx_bookings_charger_id ON bookings(charger_id);

-- Create index on user_id for faster lookups
CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON bookings(user_id);

-- Create exclusion constraint to prevent overlapping bookings
-- This will automatically create a GiST index
ALTER TABLE bookings 
ADD CONSTRAINT no_overlapping_bookings 
EXCLUDE USING GIST (
    charger_id WITH =,
    booking_range WITH &&
);

-- Trigger to update updated_at timestamp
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

-- Sample data for testing
INSERT INTO chargers (id, name, location, status, version) 
VALUES 
    ('550e8400-e29b-41d4-a716-446655440001', 'Charger A', 'Parking Lot A', 'available', 0),
    ('550e8400-e29b-41d4-a716-446655440002', 'Charger B', 'Parking Lot B', 'available', 0),
    ('550e8400-e29b-41d4-a716-446655440003', 'Charger C', 'Parking Lot C', 'available', 0)
ON CONFLICT (id) DO NOTHING;