const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs').promises;
const path = require('path');
const { JWT_SECRET } = require('../middleware/auth');
const { resolveTenantInfo } = require('../services/tenantService');
const logger = require('../services/logger');

const router = express.Router();
const DB_PATH = path.join(__dirname, '../../db.json');

// Helper function to read database
async function readDatabase() {
  try {
    const data = await fs.readFile(DB_PATH, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    logger.error('Error reading database:', error);
    return { users: [] };
  }
}

// Helper function to write database
async function writeDatabase(data) {
  try {
    await fs.writeFile(DB_PATH, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    logger.error('Error writing database:', error);
    throw new Error('Failed to save user data');
  }
}

// POST /auth/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username and password are required',
        data: null
      });
    }

    const db = await readDatabase();
    const user = db.users.find(u => u.username === username);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
        data: null
      });
    }

    const isValidPassword = await bcrypt.compare(password, user.passwordHash);
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
        data: null
      });
    }

    const tenantInfo = resolveTenantInfo(user);

    // Generate JWT token (valid for 1 hour)
    const token = jwt.sign(
      {
        username: user.username,
        tenant: tenantInfo.tenant,
        ftpBaseDir: tenantInfo.ftpBaseDir
      },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        token,
        expiresIn: '1h',
        username: user.username,
        tenant: tenantInfo.tenant,
        ftpBaseDir: tenantInfo.ftpBaseDir
      }
    });

  } catch (error) {
    logger.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed',
      data: error.message
    });
  }
});

// POST /auth/register
router.post('/register', async (req, res) => {
  try {
    const { username, password, tenant, ftpBaseDir } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username and password are required',
        data: null
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long',
        data: null
      });
    }

    const db = await readDatabase();
    
    // Check if user already exists
    const existingUser = db.users.find(u => u.username === username);
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'Username already exists',
        data: null
      });
    }

    // Hash password
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const newUser = {
      username,
      passwordHash
    };

    if (typeof tenant === 'string' && tenant.trim()) {
      newUser.tenant = tenant.trim();
    }

    if (typeof ftpBaseDir === 'string' && ftpBaseDir.trim()) {
      newUser.ftpBaseDir = ftpBaseDir.trim();
    }

    db.users.push(newUser);

    await writeDatabase(db);

    const tenantInfo = resolveTenantInfo(newUser);

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: {
        username,
        tenant: tenantInfo.tenant,
        ftpBaseDir: tenantInfo.ftpBaseDir
      }
    });

  } catch (error) {
    logger.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Registration failed',
      data: error.message
    });
  }
});

module.exports = router;
