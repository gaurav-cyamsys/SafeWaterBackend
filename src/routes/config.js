const express = require('express');
const path = require('path');
const FTPClient = require('../ftpClient');
const { authenticateToken } = require('../middleware/auth');
const logger = require('../services/logger');

const router = express.Router();

const getConfigDir = (req) => {
  if (!req.user?.ftpBaseDir) {
    throw new Error('FTP base directory is not configured for this user');
  }
  return path.posix.join(req.user.ftpBaseDir, 'ConfigFiles');
};

// GET /config/list - List and merge all config files
router.get('/list', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();

  try {
    await ftpClient.connect();
    const configDir = getConfigDir(req);

    // List JSON files
    let files = [];
    try {
      files = await ftpClient.listFiles(configDir);
    } catch (err) {
      logger.error(`Failed to list files in ${configDir}: ${err.message}`);
    }

    const jsonFiles = (files || []).filter(file => file.endsWith('.json'));

    if (jsonFiles.length === 0) {
      await ftpClient.disconnect();
      return res.json({
        success: true,
        message: 'No config files found',
        data: []
      });
    }

    const configs = [];
    const invalidFiles = [];

    // Process files one by one safely
    for (const FILENAME of jsonFiles) {
      try {
        const filePath = path.posix.join(configDir, FILENAME);
        const fileBuffer = await ftpClient.downloadFile(filePath);

        // Try to parse only if buffer exists
        if (fileBuffer && fileBuffer.length > 0) {
          try {
            const parsed = JSON.parse(fileBuffer.toString());
            parsed.FILENAME = FILENAME;
            configs.push(parsed);
          } catch (jsonErr) {
            logger.warn(`Skipping corrupted JSON file ${FILENAME}: ${jsonErr.message}`);
            invalidFiles.push({
              filename: FILENAME,
              reason: 'INVALID_JSON',
              message: jsonErr.message
            });
          }
        } else {
          logger.warn(`Skipping empty or unreadable file: ${FILENAME}`);
          invalidFiles.push({
            filename: FILENAME,
            reason: 'EMPTY_FILE',
            message: 'File is empty or unreadable'
          });
        }
      } catch (fileErr) {
        logger.error(`Error reading file ${FILENAME}: ${fileErr.message}`);
        invalidFiles.push({
          filename: FILENAME,
          reason: 'READ_ERROR',
          message: fileErr.message
        });
      }
    }

    await ftpClient.disconnect();

    const responsePayload = {
      success: true,
      message: invalidFiles.length
        ? `Config files retrieved with ${invalidFiles.length} warning${invalidFiles.length > 1 ? 's' : ''}`
        : 'Config files retrieved successfully',
      data: configs
    };

    if (invalidFiles.length) {
      responsePayload.warnings = invalidFiles;
    }

    res.json(responsePayload);

  } catch (error) {
    try { await ftpClient.disconnect(); } catch (e) {}
    logger.error('Config list error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve config files',
      data: error.message
    });
  }
});


// PUT /config/update - Update FIRMWARE_VERSION for a device
router.put('/update', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();

  try {
    const { DEVICE_ID, FIRMWARE_VERSION, FILENAME } = req.body;

    if ((!DEVICE_ID && !FILENAME) || !FIRMWARE_VERSION) {
      return res.status(400).json({
        success: false,
        message: 'DEVICE_ID or FILENAME and FIRMWARE_VERSION are required',
        data: null
      });
    }

    // Connect to FTP
    await ftpClient.connect();

    const configDir = getConfigDir(req);
    const targetFileName = FILENAME;
    const filePath = path.posix.join(configDir, targetFileName);

    // Check if device config file exists
    const fileExists = await ftpClient.fileExists(filePath);
    if (!fileExists) {
      await ftpClient.disconnect();
      return res.status(404).json({
        success: false,
        message: `Device config file ${targetFileName} not found`,
        data: null
      });
    }

    // Download existing config
    const fileBuffer = await ftpClient.downloadFile(filePath);
    const configData = JSON.parse(fileBuffer.toString());

    // Update FIRMWARE_VERSION
    configData.FIRMWARE_VERSION = FIRMWARE_VERSION;

    // Upload updated config back to FTP
    const updatedBuffer = Buffer.from(JSON.stringify(configData, null, 2));
    await ftpClient.uploadFile(updatedBuffer, filePath);

    await ftpClient.disconnect();

    res.json({
      success: true,
      message: `Config updated successfully for file ${targetFileName}`,
      data: configData
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Config update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update config',
      data: error.message
    });
  }
});

// DELETE /config/delete - Delete a specific config file
router.delete('/delete', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();

  try {
    const { DEVICE_ID, FILENAME } = req.body;

    if (!DEVICE_ID && !FILENAME) {
      return res.status(400).json({
        success: false,
        message: 'DEVICE_ID or FILENAME is required',
        data: null
      });
    }

    // Connect to FTP
    await ftpClient.connect();

    const configDir = getConfigDir(req);
    const targetFileName = FILENAME;
    const filePath = path.posix.join(configDir, targetFileName);

    // Check if device config file exists
    const fileExists = await ftpClient.fileExists(filePath);
    if (!fileExists) {
      await ftpClient.disconnect();
      return res.status(404).json({
        success: false,
        message: `Device config file ${targetFileName} not found`,
        data: null
      });
    }

    // Delete the file
    await ftpClient.deleteFile(filePath);

    await ftpClient.disconnect();

    res.json({
      success: true,
      message: `Config file deleted successfully for file ${targetFileName}`,
      data: {
        DEVICE_ID: DEVICE_ID,
        deleted_file: targetFileName
      }
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Config delete error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete config file',
      data: error.message
    });
  }
});

/// PUT /config/update-all - Update FIRMWARE_VERSION for all devices
router.put('/update-all', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();

  try {
    const { FIRMWARE_VERSION } = req.body;

    if (!FIRMWARE_VERSION) {
      logger.warn('Bulk update attempt with missing FIRMWARE_VERSION');
      return res.status(400).json({
        success: false,
        message: 'FIRMWARE_VERSION is required',
        data: null
      });
    }

    // Connect to FTP
    await ftpClient.connect();

    const configDir = getConfigDir(req);

    // List all JSON files
    const files = await ftpClient.listFiles(configDir);
    const jsonFiles = files.filter(file => file.endsWith('.json'));

    if (jsonFiles.length === 0) {
      await ftpClient.disconnect();
      logger.info('No config files found for bulk update');
      return res.json({
        success: true,
        message: 'No config files found to update',
        data: []
      });
    }

    // Update each JSON file
    const updatedConfigs = [];
    const errors = [];

    for (const fileName of jsonFiles) {
      try {
        const filePath = path.posix.join(configDir, fileName);

        // Download existing config
        const fileBuffer = await ftpClient.downloadFile(filePath);
        const configData = JSON.parse(fileBuffer.toString());

        // Update FIRMWARE_VERSION
        configData.FIRMWARE_VERSION = FIRMWARE_VERSION;

        // Upload updated config back to FTP
        const updatedBuffer = Buffer.from(JSON.stringify(configData, null, 2));
        await ftpClient.uploadFile(updatedBuffer, filePath);

        updatedConfigs.push({
          DEVICE_ID: configData.DEVICE_ID,
          FILENAME: fileName,
          FIRMWARE_VERSION: FIRMWARE_VERSION
        });

      } catch (error) {
        logger.error(`Error updating config file ${fileName}`, error.message);
        errors.push({
          filename: fileName,
          error: error.message
        });
      }
    }

    await ftpClient.disconnect();

    logger.info('Bulk config update completed', {
      updated: updatedConfigs.length,
      errors: errors.length,
      FIRMWARE_VERSION
    });

    res.json({
      success: true,
      message: `Bulk update completed. Updated ${updatedConfigs.length} files${errors.length > 0 ? ` with ${errors.length} errors` : ''}`,
      data: {
        FIRMWARE_VERSION: FIRMWARE_VERSION,
        updated_count: updatedConfigs.length,
        updated_configs: updatedConfigs,
        errors: errors
      }
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Bulk config update error', error.message);
    res.status(500).json({
      success: false,
      message: 'Failed to update all configs',
      data: error.message
    });
  }
});

// PUT /config/update-selected - Update FIRMWARE_VERSION for selected devices
router.put('/update-selected', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();

  try {
    const { FIRMWARE_VERSION, FILENAME } = req.body;

    if (!FIRMWARE_VERSION || !FILENAME) {
      logger.warn('Selected update attempt with missing parameters', { FIRMWARE_VERSION, FILENAME });
      return res.status(400).json({
        success: false,
        message: 'FIRMWARE_VERSION and FILENAME are required',
        data: null
      });
    }

    // Support both single filename string and array of filenames
    const filenames = Array.isArray(FILENAME) ? FILENAME : [FILENAME];

    if (filenames.length === 0) {
      logger.warn('Selected update attempt with empty FILENAME');
      return res.status(400).json({
        success: false,
        message: 'FILENAME must be a non-empty string or array',
        data: null
      });
    }

    await ftpClient.connect();

    const configDir = getConfigDir(req);
    const updatedConfigs = [];
    const errors = [];
    const notFound = [];

    for (const fname of filenames) {
      // Extract file name only (remove any path)
      const fileName = fname.split('/').pop();
      const filePath = path.posix.join(configDir, fileName);

      try {
        const fileExists = await ftpClient.fileExists(filePath);
        if (!fileExists) {
          notFound.push(fileName);
          logger.warn('Config file not found for selected update', { fileName });
          continue;
        }

        const fileBuffer = await ftpClient.downloadFile(filePath);
        const configData = JSON.parse(fileBuffer.toString());

        configData.FIRMWARE_VERSION = FIRMWARE_VERSION;

        const updatedBuffer = Buffer.from(JSON.stringify(configData, null, 2));
        await ftpClient.uploadFile(updatedBuffer, filePath);

        updatedConfigs.push({
          DEVICE_ID: configData.DEVICE_ID,
          FILENAME: fileName,
          FIRMWARE_VERSION: FIRMWARE_VERSION
        });

      } catch (error) {
        logger.error(`Error updating selected config for file ${fileName}`, error.message);
        errors.push({
          FILENAME: fileName,
          error: error.message
        });
      }
    }

    await ftpClient.disconnect();

    logger.info('Selected config update completed', {
      requested: filenames.length,
      updated: updatedConfigs.length,
      notFound: notFound.length,
      errors: errors.length,
      FIRMWARE_VERSION
    });

    res.json({
      success: true,
      message: `Selected update completed. Updated ${updatedConfigs.length} of ${filenames.length} requested files`,
      data: {
        FIRMWARE_VERSION: FIRMWARE_VERSION,
        requested_count: filenames.length,
        updated_count: updatedConfigs.length,
        updated_configs: updatedConfigs,
        not_found: notFound,
        errors: errors
      }
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Selected config update error', error.message);
    res.status(500).json({
      success: false,
      message: 'Failed to update selected configs',
      data: error.message
    });
  }
});

module.exports = router;
