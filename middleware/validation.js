const { body, param, query, validationResult } = require('express-validator');
const Joi = require('joi');

// Express-validator error handler
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const errorMessages = errors.array().map(error => ({
      field: error.path || error.param,
      message: error.msg,
      value: error.value
    }));
    
    console.warn('Validation Error:', {
      url: req.originalUrl,
      method: req.method,
      ip: req.ip,
      errors: errorMessages
    });
    
    return res.status(400).json({
      error: 'Validation failed',
      details: errorMessages
    });
  }
  next();
};

// Common validation schemas using Joi
const schemas = {
  // User validation
  userId: Joi.string().pattern(/^[0-9]+$/).required(),
  username: Joi.string().alphanum().min(3).max(30).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(8).max(128).pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/).required(),
  
  // Text and content validation
  textId: Joi.string().pattern(/^[0-9]+$/).required(),
  textContent: Joi.string().min(1).max(50000).required(),
  textTitle: Joi.string().min(1).max(200).required(),
  textDifficulty: Joi.string().valid('beginner', 'intermediate', 'advanced').required(),
  
  // AI request validation
  aiPrompt: Joi.string().min(1).max(4000).required(),
  aiModel: Joi.string().valid('gpt-3.5-turbo', 'gpt-4', 'claude-3-sonnet', 'claude-3-haiku').required(),
  aiTemperature: Joi.number().min(0).max(2).default(0.7),
  aiMaxTokens: Joi.number().min(1).max(4000).default(1000),
  
  // Language validation
  language: Joi.string().valid(
    'it', 'en', 'fr', 'es', 'de', 'pt', 'ru', 'zh', 'ja', 'ko', 
    'ar', 'hi', 'tr', 'pl', 'nl'
  ).required(),
  
  // Belt system validation
  beltLevel: Joi.string().valid(
    'white', 'yellow', 'orange', 'green', 'blue', 'brown', 'black'
  ).required(),
  
  // Course validation
  courseId: Joi.string().pattern(/^[0-9]+$/).required(),
  courseName: Joi.string().min(1).max(100).required(),
  courseDescription: Joi.string().max(1000),
  
  // File validation
  fileName: Joi.string().pattern(/^[a-zA-Z0-9._-]+$/).max(255).required(),
  fileType: Joi.string().valid('image', 'audio', 'video', 'document').required(),
};

// Joi validation middleware factory
const validateJoi = (schema) => {
  return (req, res, next) => {
    const { error } = schema.validate(req.body, { 
      abortEarly: false,
      stripUnknown: true 
    });
    
    if (error) {
      const errorMessages = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message,
        value: detail.context?.value
      }));
      
      console.warn('Joi Validation Error:', {
        url: req.originalUrl,
        method: req.method,
        ip: req.ip,
        errors: errorMessages
      });
      
      return res.status(400).json({
        error: 'Validation failed',
        details: errorMessages
      });
    }
    
    next();
  };
};

// Express-validator rules
const validationRules = {
  // User authentication validation
  register: [
    body('username').isAlphanumeric().isLength({ min: 3, max: 30 })
      .withMessage('Username must be 3-30 alphanumeric characters'),
    body('email').isEmail().normalizeEmail()
      .withMessage('Must be a valid email address'),
    body('password').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
      .withMessage('Password must be at least 8 characters with uppercase, lowercase, and number'),
    body('age').optional().isInt({ min: 6, max: 100 })
      .withMessage('Age must be between 6 and 100'),
    handleValidationErrors
  ],
  
  login: [
    body('email').isEmail().normalizeEmail()
      .withMessage('Must be a valid email address'),
    body('password').notEmpty()
      .withMessage('Password is required'),
    handleValidationErrors
  ],
  
  // Text content validation
  createText: [
    body('title').trim().isLength({ min: 1, max: 200 })
      .withMessage('Title must be 1-200 characters'),
    body('content').trim().isLength({ min: 1, max: 50000 })
      .withMessage('Content must be 1-50000 characters'),
    body('difficulty').isIn(['beginner', 'intermediate', 'advanced'])
      .withMessage('Difficulty must be beginner, intermediate, or advanced'),
    body('language').isIn(['it', 'en', 'fr', 'es', 'de'])
      .withMessage('Language must be a supported language code'),
    handleValidationErrors
  ],
  
  // AI request validation
  aiChat: [
    body('message').trim().isLength({ min: 1, max: 4000 })
      .withMessage('Message must be 1-4000 characters'),
    body('model').optional().isIn(['gpt-3.5-turbo', 'gpt-4', 'claude-3-sonnet'])
      .withMessage('Invalid AI model'),
    body('temperature').optional().isFloat({ min: 0, max: 2 })
      .withMessage('Temperature must be between 0 and 2'),
    body('maxTokens').optional().isInt({ min: 1, max: 4000 })
      .withMessage('Max tokens must be between 1 and 4000'),
    handleValidationErrors
  ],
  
  // Translation validation
  translate: [
    body('text').trim().isLength({ min: 1, max: 5000 })
      .withMessage('Text must be 1-5000 characters'),
    body('targetLanguage').isIn([
      'it', 'en', 'fr', 'es', 'de', 'pt', 'ru', 'zh', 'ja', 'ko', 
      'ar', 'hi', 'tr', 'pl', 'nl'
    ]).withMessage('Invalid target language'),
    body('sourceLanguage').optional().isIn([
      'it', 'en', 'fr', 'es', 'de', 'pt', 'ru', 'zh', 'ja', 'ko', 
      'ar', 'hi', 'tr', 'pl', 'nl'
    ]).withMessage('Invalid source language'),
    handleValidationErrors
  ],
  
  // Course validation
  createCourse: [
    body('name').trim().isLength({ min: 1, max: 100 })
      .withMessage('Course name must be 1-100 characters'),
    body('description').optional().isLength({ max: 1000 })
      .withMessage('Description must be less than 1000 characters'),
    body('difficulty').isIn(['beginner', 'intermediate', 'advanced'])
      .withMessage('Difficulty must be beginner, intermediate, or advanced'),
    body('beltLevel').isIn(['white', 'yellow', 'orange', 'green', 'blue', 'brown', 'black'])
      .withMessage('Invalid belt level'),
    handleValidationErrors
  ],
  
  // Parameter validation
  validateUserId: [
    param('userId').isInt({ min: 1 })
      .withMessage('User ID must be a positive integer'),
    handleValidationErrors
  ],
  
  validateTextId: [
    param('textId').isInt({ min: 1 })
      .withMessage('Text ID must be a positive integer'),
    handleValidationErrors
  ],
  
  validateCourseId: [
    param('courseId').isInt({ min: 1 })
      .withMessage('Course ID must be a positive integer'),
    handleValidationErrors
  ],
  
  // Query validation
  validatePagination: [
    query('page').optional().isInt({ min: 1 })
      .withMessage('Page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 100 })
      .withMessage('Limit must be between 1 and 100'),
    handleValidationErrors
  ]
};

// Joi schemas for complex validation
const joiSchemas = {
  userProfile: Joi.object({
    username: schemas.username,
    email: schemas.email,
    age: Joi.number().integer().min(6).max(100).optional(),
    beltLevel: schemas.beltLevel.optional(),
    preferredLanguage: schemas.language.optional(),
    avatarStyle: Joi.string().max(50).optional(),
    settings: Joi.object({
      theme: Joi.string().valid('light', 'dark').default('light'),
      notifications: Joi.boolean().default(true),
      soundEffects: Joi.boolean().default(true),
      difficulty: Joi.string().valid('easy', 'medium', 'hard').default('medium')
    }).optional()
  }),
  
  aiRequest: Joi.object({
    prompt: schemas.aiPrompt,
    model: schemas.aiModel.optional(),
    temperature: schemas.aiTemperature.optional(),
    maxTokens: schemas.aiMaxTokens.optional(),
    context: Joi.object({
      userId: schemas.userId.optional(),
      beltLevel: schemas.beltLevel.optional(),
      language: schemas.language.optional()
    }).optional()
  }),
  
  textAnalysis: Joi.object({
    content: schemas.textContent,
    analysisType: Joi.string().valid('grammar', 'vocabulary', 'style', 'comprehension').required(),
    targetLevel: schemas.beltLevel.optional(),
    language: schemas.language.optional()
  })
};

module.exports = {
  validationRules,
  joiSchemas,
  validateJoi,
  handleValidationErrors,
  schemas
};