const express = require('express');
const cors = require('cors');
require('dotenv').config({ quiet: true });

// Import routes
const authRoute = require('./src/routes/auth');
const firmwareRoute = require('./src/routes/firmware');
const configRoute = require('./src/routes/config');
const dataRoute = require('./src/routes/data');
const deviceRoute=require('./src/routes/device')
const errorHandler = require('./src/middleware/errorHandler');
const logger = require('./src/services/logger');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req, res, next) => {
  logger.info(`${req.method} ${req.originalUrl} - IP: ${req.ip}`);
  next();
});

// Health check endpoint (unprotected)
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Server is running',
    data: {
      timestamp: new Date().toISOString(),
      version: '2.0.0',
      endpoints: [
        'GET / - Health check',
        'POST /auth/login - User login',
        'POST /auth/register - User registration',
        'POST /upload-firmware - Upload firmware files (protected)',
        'GET /config/list - List all config files (protected)',
        'PUT /config/update - Update device config (protected)',
        'DELETE /config/delete - Delete device config (protected)'
      ]
    }
  });
});

// API routes
app.use('/auth', authRoute);
app.use('/firmware', firmwareRoute);
app.use('/config', configRoute);
app.use('/api/data',dataRoute)
app.use('/api/device',deviceRoute);
// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Endpoint not found',
    data: `${req.method} ${req.originalUrl} is not a valid endpoint`
  });
});

// Global error handler
app.use(errorHandler);

// Start server
app.listen(PORT, () => {
  logger.info(`🚀 OTA FTP Server running on port ${PORT}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  logger.info('\n🛑 Shutting down server...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('\n🛑 Shutting down server...');
  process.exit(0);
});
