const jwt = require('jsonwebtoken');
const { resolveTenantInfo } = require('../services/tenantService');

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access token required',
      data: null
    });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({
        success: false,
        message: 'Invalid or expired token',
        data: null
      });
    }
    const tenantInfo = resolveTenantInfo(user);
    req.user = { ...user, ...tenantInfo };
    next();
  });
};

module.exports = { authenticateToken, JWT_SECRET };
