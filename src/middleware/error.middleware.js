/**
 * Global error handling middleware
 */
function errorHandler(err, req, res, next) {
    console.error('Unhandled error:', err);
  
    // Set correlation ID if available
    const correlationId = req.headers['x-correlation-id'];
    if (correlationId) {
      res.setHeader('X-Correlation-Id', correlationId);
    }
  
    // Default error response
    const statusCode = err.statusCode || 500;
    const errorResponse = {
      error: err.message || 'Internal server error',
      errorCode: err.errorCode || 'INTERNAL_ERROR',
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    };
  
    res.status(statusCode).json(errorResponse);
  }
  
  /**
   * 404 Not Found handler
   */
  function notFoundHandler(req, res) {
    res.status(404).json({
      error: 'Route not found',
      errorCode: 'NOT_FOUND',
      path: req.path,
    });
  }
  
  module.exports = {
    errorHandler,
    notFoundHandler,
  };