const redisAvailabilityService = require('./redis-availability.service');
const bookingRepository = require('../repositories/booking.repository');
const { v4: uuidv4 } = require('uuid');

const ErrorCode = {
  ALREADY_BOOKED: 'ALREADY_BOOKED',
  REDIS_LOCK_FAILED: 'REDIS_LOCK_FAILED',
  DATABASE_CONFLICT: 'DATABASE_CONFLICT',
  VERSION_MISMATCH: 'VERSION_MISMATCH',
  INVALID_TIME_SLOT: 'INVALID_TIME_SLOT',
  CHARGER_NOT_FOUND: 'CHARGER_NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
};

const BookingStatus = {
  CONFIRMED: 'CONFIRMED',
  PENDING: 'PENDING',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
};

class BookingService {
  /**
   * Reserve a charger for the specified time slot
   * @param {Object} request - Reservation request
   * @param {string} idempotencyKey - Idempotency key for duplicate prevention
   * @param {string} correlationId - Correlation ID for tracing
   * @returns {Object} Result object with success/failure details
   */
  async reserveCharger(request, idempotencyKey, correlationId = uuidv4()) {
    const { chargerId, userId, date, startTime, endTime } = request;

    // LAYER 1: Redis Fast-Fail
    const lockResult = await redisAvailabilityService.tryAcquireLock(
      chargerId,
      date,
      startTime,
      endTime
    );

    if (!lockResult.success) {
      if (lockResult.occupiedSlot !== undefined) {
        return {
          success: false,
          error: {
            error: 'The selected time slot is already booked',
            errorCode: ErrorCode.ALREADY_BOOKED,
            details: { occupied_slot: lockResult.occupiedSlot },
          },
        };
      }

      return {
        success: false,
        error: {
          error: 'Temporary system unavailability. Please retry.',
          errorCode: ErrorCode.REDIS_LOCK_FAILED,
          details: { redis_error: lockResult.error },
        },
      };
    }

    const bitPositions = lockResult.bitPositions;

    // LAYER 2 & 3: PostgreSQL Transaction with Optimistic Locking
    try {
      const chargerVersion = await bookingRepository.getChargerVersion(chargerId);

      if (chargerVersion === null) {
        await redisAvailabilityService.releaseLock(chargerId, date, bitPositions);
        return {
          success: false,
          error: {
            error: 'Charger not found',
            errorCode: ErrorCode.CHARGER_NOT_FOUND,
          },
        };
      }

      const startDateTime = `${date}T${startTime}:00`;
      const endDateTime = `${date}T${endTime}:00`;

      const dbResult = await bookingRepository.insertBooking(
        chargerId,
        userId,
        startDateTime,
        endDateTime,
        idempotencyKey,
        chargerVersion
      );

      switch (dbResult.status) {
        case 'success':

          return {
            success: true,
            data: {
              bookingId: dbResult.bookingId,
              chargerId,
              userId,
              bookingRange: dbResult.bookingRange,
              status: BookingStatus.CONFIRMED,
              message: 'Booking confirmed successfully',
            },
          };

        case 'duplicate':
          // Don't release Redis lock - it's already set correctly
          return {
            success: true,
            data: {
              bookingId: dbResult.bookingId,
              chargerId,
              userId,
              bookingRange: 'Existing booking',
              status: BookingStatus.CONFIRMED,
              message: 'Booking already exists (idempotent request)',
            },
          };

        case 'overlap_conflict':
          await redisAvailabilityService.releaseLock(chargerId, date, bitPositions);
          return {
            success: false,
            error: {
              error: dbResult.message,
              errorCode: ErrorCode.DATABASE_CONFLICT,
            },
          };

        case 'version_mismatch':
          await redisAvailabilityService.releaseLock(chargerId, date, bitPositions);
          return {
            success: false,
            error: {
              error: 'Charger information changed. Please refresh and try again.',
              errorCode: ErrorCode.VERSION_MISMATCH,
            },
          };

        case 'duplicate_key':
          await redisAvailabilityService.releaseLock(chargerId, date, bitPositions);
          return {
            success: false,
            error: {
              error: 'Duplicate request detected',
              errorCode: ErrorCode.INTERNAL_ERROR,
            },
          };

        case 'database_error':
        default:
          await redisAvailabilityService.releaseLock(chargerId, date, bitPositions);
          return {
            success: false,
            error: {
              error: 'An unexpected error occurred. Please try again.',
              errorCode: ErrorCode.INTERNAL_ERROR,
            },
          };
      }
    } catch (error) {
      console.error('Booking service error:', error);
      await redisAvailabilityService.releaseLock(chargerId, date, bitPositions);
      return {
        success: false,
        error: {
          error: 'An unexpected error occurred',
          errorCode: ErrorCode.INTERNAL_ERROR,
        },
      };
    }
  }
}

module.exports = {
  bookingService: new BookingService(),
  ErrorCode,
  BookingStatus,
};