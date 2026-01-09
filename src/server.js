const app = require('./app');
const { initializeRedis } = require('./config/redis.config');
const { initializeDatabase } = require('./config/database.config');

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    // Initialize Redis connection
    await initializeRedis();
    console.log('Redis connection initialized');

    // Initialize PostgreSQL connection
    await initializeDatabase();
    console.log('Database connection initialized');

    // Start Express server
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});

startServer();