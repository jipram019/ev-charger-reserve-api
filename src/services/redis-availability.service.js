const { getRedisClient } = require('../config/redis.config');

const SLOTS_PER_DAY = 96; // 15-minute intervals in 24 hours
const MINUTES_PER_SLOT = 15;
const AVAILABILITY_KEY_PREFIX = 'availability';

class RedisAvailabilityService {
  /**
   * Try to acquire lock for the given time slots
   * @returns {Object} { success: boolean, bitPositions?: number[], occupiedSlot?: number, error?: string }
   */
  async tryAcquireLock(chargerId, date, startTime, endTime) {
    const redis = getRedisClient();
    const key = this._buildAvailabilityKey(chargerId, date);
    const bitPositions = this._calculateBitPositions(startTime, endTime);

    try {
      const luaScript = `
        local key = KEYS[1]
        local positions = cjson.decode(ARGV[1])
        
        -- Check all bits first
        for i, pos in ipairs(positions) do
          local bit = redis.call('GETBIT', key, pos)
          if bit == 1 then
            return cjson.encode({success = false, occupied_slot = pos})
          end
        end
        
        -- All bits are 0, set them to 1
        for i, pos in ipairs(positions) do
          redis.call('SETBIT', key, pos, 1)
        end
        
        -- Set expiration (24 hours after the booking date)
        redis.call('EXPIRE', key, 86400)
        
        return cjson.encode({success = true})
      `;

      const result = await redis.eval(
        luaScript,
        1,
        key,
        JSON.stringify(bitPositions)
      );

      const parsedResult = JSON.parse(result);

      if (parsedResult.success) {
        console.log(`Redis lock acquired successfully for charger=${chargerId}`);
        return {
          success: true,
          bitPositions,
        };
      } else {
        console.warn(
          `Redis lock failed - slot ${parsedResult.occupied_slot} already occupied for charger=${chargerId}`
        );
        return {
          success: false,
          occupiedSlot: parsedResult.occupied_slot,
        };
      }
    } catch (error) {
      console.error('Redis lock acquisition failed with exception:', error);
      return {
        success: false,
        error: error.message || 'Unknown error',
      };
    }
  }

  /**
   * Release lock for the given bit positions
   */
  async releaseLock(chargerId, date, bitPositions) {
    const redis = getRedisClient();
    const key = this._buildAvailabilityKey(chargerId, date);

    try {
      const luaScript = `
        local key = KEYS[1]
        local positions = cjson.decode(ARGV[1])
        
        for i, pos in ipairs(positions) do
          redis.call('SETBIT', key, pos, 0)
        end
        
        return true
      `;

      await redis.eval(luaScript, 1, key, JSON.stringify(bitPositions));

      console.log(
        `Released Redis lock for charger=${chargerId}, slots=${bitPositions.join(',')}`
      );
    } catch (error) {
      console.error('Failed to release Redis lock:', error);
    }
  }

  /**
   * Calculate bit positions for the given time range
   */
  _calculateBitPositions(startTime, endTime) {
    // Parse time strings (HH:MM format)
    const [startHour, startMin] = startTime.split(':').map(Number);
    const [endHour, endMin] = endTime.split(':').map(Number);

    const startMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;

    const startSlot = Math.floor(startMinutes / MINUTES_PER_SLOT);
    const endSlot = Math.floor((endMinutes - 1) / MINUTES_PER_SLOT) + 1;

    if (startSlot >= endSlot) {
      throw new Error('Invalid time range: start must be before end');
    }

    if (endSlot > SLOTS_PER_DAY) {
      throw new Error('Time range exceeds 24 hours');
    }

    const positions = [];
    for (let i = startSlot; i < endSlot; i++) {
      positions.push(i);
    }

    return positions;
  }

  /**
   * Build Redis key for availability bitmap
   */
  _buildAvailabilityKey(chargerId, date) {
    return `${AVAILABILITY_KEY_PREFIX}:${chargerId}:${date}`;
  }
}

module.exports = new RedisAvailabilityService();