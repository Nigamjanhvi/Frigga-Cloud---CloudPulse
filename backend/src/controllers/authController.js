const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../models/User');
const { getJwtSecret } = require('../middleware/auth');

const registerSchema = z.object({
  name: z
    .string({
      error: (issue) => (issue.input === undefined ? 'Name is required' : 'Name must be a string'),
    })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name cannot exceed 80 characters'),
  email: z
    .string({
      error: (issue) => (issue.input === undefined ? 'Email is required' : 'Email must be a string'),
    })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address')
    .max(254, 'Email cannot exceed 254 characters'),
  password: z
    .string({
      error: (issue) =>
        issue.input === undefined ? 'Password is required' : 'Password must be a string',
    })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
});

const loginSchema = z.object({
  email: z
    .string({
      error: (issue) => (issue.input === undefined ? 'Email is required' : 'Email must be a string'),
    })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address'),
  password: z
    .string({
      error: (issue) =>
        issue.input === undefined ? 'Password is required' : 'Password must be a string',
    })
    .min(1, 'Password is required')
    .max(128, 'Password cannot exceed 128 characters'),
});

const signToken = (userId) => {
  return jwt.sign({ id: String(userId) }, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    algorithm: 'HS256',
  });
};

const formatUser = (user) => ({
  id: user._id ? user._id.toString() : String(user.id),
  name: user.name,
  email: user.email,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const register = async (req, res, next) => {
  try {
    const { name, email, password } = registerSchema.parse(req.body);

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      });
    }

    const user = await User.create({ name, email, password });
    const token = signToken(user._id);

    return res.status(201).json({
      success: true,
      token,
      user: formatUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    const token = signToken(user._id);

    return res.status(200).json({
      success: true,
      token,
      user: formatUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

const getMe = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    return res.status(200).json({
      success: true,
      user: formatUser(req.user),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  register,
  login,
  getMe,
  registerSchema,
  loginSchema,
};
