const { getPool } = require('../config/database.config');

class BookingRepository {
  /**
   * Insert a new booking with optimistic locking
   * @returns {Object} Result object with status and data
   */
  async insertBooking(chargerId, userId, startTime, endTime, idempotencyKey, currentVersion) {
    const pool = getPool();
    const client = await pool.connect();

    try {
      // Start transaction with SERIALIZABLE isolation
      await client.query('BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE');

      // Step 1: Check if idempotency key already exists
      const existingBooking = await this._checkExistingBooking(client, idempotencyKey);
      if (existingBooking) {
        await client.query('COMMIT');
        return {
          status: 'duplicate',
          bookingId: existingBooking,
        };
      }

      // Step 2: Insert booking
      const insertSql = `
        INSERT INTO bookings (
          id,
          charger_id, 
          user_id, 
          booking_range, 
          idempotency_key,
          status,
          created_at,
          updated_at
        )
        VALUES (
          gen_random_uuid(),
          $1,
          $2,
          tsrange($3, $4, '[)'),
          $5,
          'confirmed',
          NOW(),
          NOW()
        )
        RETURNING id, booking_range::text
      `;

      const insertResult = await client.query(insertSql, [
        chargerId,
        userId,
        startTime,
        endTime,
        idempotencyKey,
      ]);

      const bookingId = insertResult.rows[0].id;
      const bookingRange = insertResult.rows[0].booking_range;

      // Step 3: Update charger status with optimistic locking
      const updateResult = await this._updateChargerWithOptimisticLock(
        client,
        chargerId,
        currentVersion
      );

      if (!updateResult) {
        await client.query('ROLLBACK');
        return {
          status: 'version_mismatch',
          message: 'Charger version mismatch',
        };
      }

      await client.query('COMMIT');

      return {
        status: 'success',
        bookingId,
        bookingRange,
      };
    } catch (error) {
      await client.query('ROLLBACK');

      console.error('Database error:', error);

      // Handle constraint violations
      if (error.code === '23505') {
        // Unique constraint violation
        if (error.constraint === 'bookings_idempotency_key_key') {
          return {
            status: 'duplicate_key',
            message: 'Duplicate idempotency key',
          };
        }
      }

      if (error.code === '23P01') {
        // Exclusion constraint violation (no_overlapping_bookings)
        return {
          status: 'overlap_conflict',
          message: 'Time slot overlaps with existing booking',
        };
      }

      return {
        status: 'database_error',
        message: error.message || 'Unknown database error',
      };
    } finally {
      client.release();
    }
  }

  /**
   * Update charger with optimistic locking
   */
  async _updateChargerWithOptimisticLock(client, chargerId, currentVersion) {
    const updateSql = `
      UPDATE chargers 
      SET 
        status = 'booked',
        version = version + 1,
        updated_at = NOW()
      WHERE 
        id = $1 
        AND version = $2
    `;

    const result = await client.query(updateSql, [chargerId, currentVersion]);
    return result.rowCount > 0;
  }

  /**
   * Check if a booking with the given idempotency key exists
   */
  async _checkExistingBooking(client, idempotencyKey) {
    const sql = `
      SELECT id FROM bookings 
      WHERE idempotency_key = $1
    `;

    const result = await client.query(sql, [idempotencyKey]);

    if (result.rows.length > 0) {
      return result.rows[0].id;
    }

    return null;
  }

  /**
   * Get charger version for optimistic locking
   */
  async getChargerVersion(chargerId) {
    const pool = getPool();
    const sql = `
      SELECT version FROM chargers 
      WHERE id = $1
    `;

    try {
      const result = await pool.query(sql, [chargerId]);

      if (result.rows.length > 0) {
        return result.rows[0].version;
      }

      return null;
    } catch (error) {
      console.error('Error getting charger version:', error);
      throw error;
    }
  }
}

module.exports = new BookingRepository();