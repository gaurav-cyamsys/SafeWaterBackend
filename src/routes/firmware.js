const express = require('express');
const multer = require('multer');
const path = require('path');
const FTPClient = require('../ftpClient');
const { authenticateToken } = require('../middleware/auth');
const logger = require('../services/logger');

const router = express.Router();

const getFirmwareDir = (req) => {
  if (!req.user?.ftpBaseDir) {
    throw new Error('FTP base directory is not configured for this user');
  }
  return path.posix.join(req.user.ftpBaseDir, 'FirmwareFiles');
};

// Configure multer for memory storage, single file only
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024 // 2 MB limit
  }
});

// GET /firmware/list - List all firmware files
router.get('/list', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();
  
  try {
    await ftpClient.connect();

    const firmwareDir = getFirmwareDir(req);
    const files = await ftpClient.listFiles(firmwareDir);
    
    if (files.length === 0) {
      await ftpClient.disconnect();
      return res.json({
        success: true,
        message: 'No firmware files found',
        data: []
      });
    }

    const firmwareFiles = files.map(fileName => ({
      filename: fileName,
      version: fileName.replace('FR_', '').replace('.bin', ''),
      path: `${firmwareDir}/${fileName}`
    }));

    await ftpClient.disconnect();

    res.json({
      success: true,
      message: 'Firmware files retrieved successfully',
      data: firmwareFiles
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Firmware list error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve firmware files',
      data: error.message
    });
  }
});

// DELETE /firmware/delete - Delete a specific firmware file
router.delete('/delete', authenticateToken, async (req, res) => {
  const ftpClient = new FTPClient();
  
  try {
    const { version } = req.body;

    if (!version) {
      return res.status(400).json({
        success: false,
        message: 'Version is required',
        data: null
      });
    }

    await ftpClient.connect();

    const firmwareDir = getFirmwareDir(req);
    const fileName = `FR_${version}.bin`;
    const filePath = path.posix.join(firmwareDir, fileName);

    const fileExists = await ftpClient.fileExists(filePath);
    if (!fileExists) {
      await ftpClient.disconnect();
      return res.status(404).json({
        success: false,
        message: `Firmware file ${fileName} not found`,
        data: null
      });
    }

    await ftpClient.deleteFile(filePath);

    await ftpClient.disconnect();

    res.json({
      success: true,
      message: `Firmware file deleted successfully`,
      data: {
        version: version,
        deleted_file: fileName
      }
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Firmware delete error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete firmware file',
      data: error.message
    });
  }
});

// POST /upload-firmware - Upload a single firmware file
router.post('/upload', authenticateToken, upload.single('file'), async (req, res) => {
  const ftpClient = new FTPClient();
  
  try {
    if (!req.body.version) {
      return res.status(400).json({
        success: false,
        message: 'Version field is required',
        data: null
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded',
        data: null
      });
    }

    // Check for .bin extension
    if (!req.file.originalname.toLowerCase().endsWith('.bin')) {
      return res.status(400).json({
        success: false,
        message: 'Only .bin files are allowed',
        data: null
      });
    }

    const version = req.body.version.trim();
    if (!version) {
      return res.status(400).json({
        success: false,
        message: 'Version cannot be empty',
        data: null
      });
    }

    await ftpClient.connect();

    const firmwareDir = getFirmwareDir(req);
    await ftpClient.ensureDirectory(firmwareDir);

    const fileName = `FR_${version}.bin`;
    const remotePath = path.posix.join(firmwareDir, fileName);
    const exists = await ftpClient.fileExists(remotePath);

    if (exists) {
      await ftpClient.disconnect();
      return res.status(409).json({
        success: false,
        message: `Firmware version ${version} already exists. Please replace the version.`,
        data: null
      });
    }

    await ftpClient.uploadFile(req.file.buffer, remotePath);

    await ftpClient.disconnect();

    res.json({
      success: true,
      message: `Firmware version ${version} uploaded successfully`,
      data: {
        version: version,
        file: {
          originalName: req.file.originalname,
          savedAs: fileName,
          size: req.file.size,
          uploaded: true
        }
      }
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Firmware upload error:', error);
    res.status(500).json({
      success: false,
      message: 'Firmware upload failed',
      data: error.message
    });
  }
});

// PUT /replace - Replace a single firmware file
router.put('/replace', authenticateToken, upload.single('file'), async (req, res) => {
  const ftpClient = new FTPClient();
  
  try {
    if (!req.body.version) {
      return res.status(400).json({
        success: false,
        message: 'Version field is required',
        details: null
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file provided for replace',
        details: null
      });
    }

    // Check for .bin extension
    if (!req.file.originalname.toLowerCase().endsWith('.bin')) {
      return res.status(400).json({
        success: false,
        message: 'Only .bin files are allowed',
        data: null
      });
    }

    const version = req.body.version.trim();
    if (!version) {
      return res.status(400).json({
        success: false,
        message: 'Version cannot be empty',
        details: null
      });
    }

    await ftpClient.connect();

    const firmwareDir = getFirmwareDir(req);
    const fileName = `FR_${version}.bin`;
    const remotePath = path.posix.join(firmwareDir, fileName);

    // Only allow replace if file exists
    const exists = await ftpClient.fileExists(remotePath);
    if (!exists) {
      await ftpClient.disconnect();
      return res.status(404).json({
        success: false,
        message: `Firmware version ${version} does not exist. Cannot replace.`,
        details: null
      });
    }

    await ftpClient.deleteFile(remotePath);
    await ftpClient.ensureDirectory(firmwareDir);
    await ftpClient.uploadFile(req.file.buffer, remotePath);

    await ftpClient.disconnect();

    res.json({
      success: true,
      message: `Firmware version ${version} replaced successfully`,
      data: {
        version: version,
        file: {
          originalName: req.file.originalname,
          savedAs: fileName,
          size: req.file.size,
          replaced: true
        }
      }
    });

  } catch (error) {
    await ftpClient.disconnect();
    logger.error('Firmware replace error:', error);
    res.status(500).json({
      success: false,
      message: 'Firmware replace failed',
      data: error.message
    });
  }
});

module.exports = router;
