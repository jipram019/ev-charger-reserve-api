# EV Charger Booking System

A (hypothetical) EV charger reservation API built with Node.js, Express, PostgreSQL, and Redis.

## Quick Start

### Prerequisites
- Node.js >= 16
- Docker & Docker Compose

### Setup & Run

```bash
# Clone and install
npm install

# Start services (PostgreSQL + Redis + App)
docker-compose up -d

# View logs
docker-compose logs -f app
```

The API will be available at `http://localhost:3000`

### Test the API

```bash
# Create a booking
curl -X POST http://localhost:3000/api/v1/bookings/reserve \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{
    "chargerId": "550e8400-e29b-41d4-a716-446655440001",
    "userId": "123e4567-e89b-12d3-a456-426614174000",
    "date": "2026-01-15",
    "startTime": "09:00",
    "endTime": "11:00"
  }'

# Check health
curl http://localhost:3000/health
```

## API Endpoint

**POST** `/api/v1/bookings/reserve`

**Headers:**
- `Content-Type: application/json`
- `Idempotency-Key: <UUID>` (required)
- `X-Correlation-Id: <UUID>` (optional)

**Request Body:**
```json
{
  "chargerId": "uuid",
  "userId": "uuid",
  "date": "YYYY-MM-DD",
  "startTime": "HH:MM",
  "endTime": "HH:MM"
}
```

**Success Response (201):**
```json
{
  "bookingId": "uuid",
  "chargerId": "uuid",
  "userId": "uuid",
  "bookingRange": "[\"2026-01-15 09:00:00\",\"2026-01-15 11:00:00\")",
  "status": "CONFIRMED",
  "message": "Booking confirmed successfully"
}
```

## Features

- ✅ Multi-layer concurrency control (Redis + PostgreSQL + Optimistic Locking)
- ✅ Idempotent requests with UUID keys
- ✅ Automatic conflict detection for overlapping bookings
- ✅ 15-minute time slot granularity (96 slots per day)
- ✅ Request tracing with correlation IDs
- ✅ Comprehensive error handling

## Architecture

1. **Layer 1 (Redis)**: Fast-fail bitmap check for time slot availability
2. **Layer 2 (PostgreSQL)**: SERIALIZABLE transaction with exclusion constraints
3. **Layer 3 (Optimistic Locking)**: Version-based charger status updates

## Project Structure

```
├── src/
│   ├── config/           # Database & Redis configuration
│   ├── middleware/       # Error handling
│   ├── repositories/     # Database operations
│   ├── routes/          # API routes
│   ├── services/        # Business logic
│   ├── app.js           # Express app
│   └── server.js        # Entry point
├── database/
│   └── schema.sql       # PostgreSQL schema
├── docker-compose.yml   # Container orchestration
└── package.json
```

## Environment Variables

Copy `.env.example` to `.env` and configure:

```env
PORT=3000
DB_HOST=localhost
DB_NAME=charger_booking
REDIS_HOST=localhost
```

## Error Codes

| Code | Description | HTTP Status |
|------|-------------|-------------|
| `ALREADY_BOOKED` | Time slot occupied | 409 |
| `DATABASE_CONFLICT` | Overlapping booking | 409 |
| `VERSION_MISMATCH` | Concurrent update detected | 409 |
| `CHARGER_NOT_FOUND` | Invalid charger ID | 404 |
| `INVALID_TIME_SLOT` | Bad request format | 400 |
| `REDIS_LOCK_FAILED` | System unavailable | 500 |

## Stop Services

```bash
docker-compose down
```