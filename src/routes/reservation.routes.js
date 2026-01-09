const express = require('express');
const { bookingService, ErrorCode } = require('../services/booking.service');
const { validate } = require('uuid');
const { v4: uuidv4 } = require('uuid');

const router = express.Router();

/**
 * POST /api/v1/bookings/reserve
 * Reserve a charger for a specific time slot
 */
router.post('/reserve', async (req, res, next) => {
  try {
    const { chargerId, userId, date, startTime, endTime } = req.body;

    // Validate required headers
    const idempotencyKey = req.headers['idempotency-key'];
    if (!idempotencyKey) {
      return res.status(400).json({
        error: 'Idempotency-Key header is required',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Validate idempotency key format
    if (!validate(idempotencyKey)) {
      return res.status(400).json({
        error: 'Invalid Idempotency-Key format. Must be a valid UUID.',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Get or generate correlation ID
    let correlationId = req.headers['x-correlation-id'];
    if (correlationId) {
      try {
        if (!validate(correlationId)) {
          correlationId = uuidv4();
        }
      } catch (e) {
        correlationId = uuidv4();
      }
    } else {
      correlationId = uuidv4();
    }

    // Validate request body
    if (!chargerId || !userId || !date || !startTime || !endTime) {
      return res.status(400).json({
        error: 'Missing required fields: chargerId, userId, date, startTime, endTime',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Validate UUID formats
    if (!validate(chargerId) || !validate(userId)) {
      return res.status(400).json({
        error: 'Invalid UUID format for chargerId or userId',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Validate date format (YYYY-MM-DD)
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(date)) {
      return res.status(400).json({
        error: 'Invalid date format. Use YYYY-MM-DD',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Validate time format (HH:MM)
    const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
    if (!timeRegex.test(startTime) || !timeRegex.test(endTime)) {
      return res.status(400).json({
        error: 'Invalid time format. Use HH:MM',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Validate time range
    if (startTime >= endTime) {
      return res.status(400).json({
        error: 'Start time must be before end time',
        errorCode: ErrorCode.INVALID_TIME_SLOT,
      });
    }

    // Execute reservation
    const result = await bookingService.reserveCharger(
      { chargerId, userId, date, startTime, endTime },
      idempotencyKey,
      correlationId
    );

    // Set correlation ID header
    res.setHeader('X-Correlation-Id', correlationId);

    if (result.success) {
      return res.status(201).json(result.data);
    } else {
      // Determine HTTP status code based on error code
      let statusCode = 500;
      switch (result.error.errorCode) {
        case ErrorCode.ALREADY_BOOKED:
        case ErrorCode.DATABASE_CONFLICT:
        case ErrorCode.VERSION_MISMATCH:
          statusCode = 409; // Conflict
          break;
        case ErrorCode.CHARGER_NOT_FOUND:
          statusCode = 404; // Not Found
          break;
        case ErrorCode.INVALID_TIME_SLOT:
          statusCode = 400; // Bad Request
          break;
        case ErrorCode.REDIS_LOCK_FAILED:
        case ErrorCode.INTERNAL_ERROR:
        default:
          statusCode = 500; // Internal Server Error
          break;
      }

      return res.status(statusCode).json(result.error);
    }
  } catch (error) {
    next(error);
  }
});

module.exports = router;