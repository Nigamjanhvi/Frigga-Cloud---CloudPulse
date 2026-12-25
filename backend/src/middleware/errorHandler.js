const { ZodError } = require('zod');

class AppError extends Error {
  constructor(message, statusCode = 500, errors = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

const notFoundHandler = (req, res, _next) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

const errorHandler = (err, _req, res, _next) => {
  // Zod request validation errors
  if (err instanceof ZodError || err?.name === 'ZodError') {
    const issues = Array.isArray(err.issues) ? err.issues : [];
    const formattedErrors = issues.map((issue) => ({
      field: Array.isArray(issue.path) && issue.path.length > 0 ? issue.path.join('.') : 'body',
      message: issue.message,
    }));

    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: formattedErrors,
    });
  }

  // Mongoose schema validation errors
  if (err?.name === 'ValidationError' && err.errors) {
    const formattedErrors = Object.values(err.errors).map((fieldError) => ({
      field: fieldError.path || 'field',
      message: fieldError.message,
    }));

    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: formattedErrors,
    });
  }

  // Mongoose duplicate key error (E11000)
  if (err?.code === 11000) {
    const duplicateFields = err.keyValue ? Object.keys(err.keyValue) : [];
    const fieldName = duplicateFields.find((key) => key !== 'userId') || duplicateFields[0] || 'field';
    const readableField = fieldName.charAt(0).toUpperCase() + fieldName.slice(1);

    return res.status(409).json({
      success: false,
      message: `${readableField} is already in use`,
      errors: [{ field: fieldName, message: `${readableField} must be unique` }],
    });
  }

  // Mongoose invalid ObjectId / cast errors
  if (err?.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: `Invalid ${err.path || 'identifier'} format`,
    });
  }

  // Malformed JSON request body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request body',
    });
  }

  // JWT verification and expiration errors
  if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      message:
        err.name === 'TokenExpiredError'
          ? 'Authentication token has expired'
          : 'Invalid authentication token',
    });
  }

  const statusCode =
    Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;

  const isProduction = process.env.NODE_ENV === 'production';

  if (statusCode >= 500 && !isProduction) {
    console.error('[ErrorHandler]', err);
  }

  const responsePayload = {
    success: false,
    message:
      statusCode === 500 && isProduction
        ? 'Internal server error'
        : err?.message || 'Internal server error',
  };

  if (Array.isArray(err?.errors)) {
    responsePayload.errors = err.errors;
  }

  if (process.env.NODE_ENV === 'development' && err?.stack) {
    responsePayload.stack = err.stack;
  }

  return res.status(statusCode).json(responsePayload);
};

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
