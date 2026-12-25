const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

// In-memory ephemeral secret used only when JWT_SECRET is unset in non-production environments
const FALLBACK_JWT_SECRET = crypto.randomBytes(32).toString('hex');

const getJwtSecret = () => {
  const configuredSecret = process.env.JWT_SECRET;
  if (typeof configuredSecret === 'string' && configuredSecret.trim().length > 0) {
    return configuredSecret.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be configured in production.');
  }

  return FALLBACK_JWT_SECRET;
};

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please provide a Bearer token.',
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Token is empty.',
      });
    }

    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || typeof decoded.id !== 'string' || !decoded.id.trim()) {
      return res.status(401).json({
        success: false,
        message: 'Invalid authentication token payload.',
      });
    }

    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication failed. User account not found.',
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  protect,
  getJwtSecret,
};
