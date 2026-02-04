require('dotenv').config({ path: __dirname + '/.env' });

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const compression = require('compression');

// Security middleware imports
const {
  generalLimiter,
  apiLimiter,
  aiLimiter,
  authLimiter,
  uploadLimiter,
  helmetConfig,
  sanitizeInput,
  requestLogger,
  errorHandler
} = require('./middleware/security');

// API Proxy
const apiProxy = require('./services/apiProxy');

const app = express();
const PORT = process.env.PORT || 3001;

// 🔍 Environment check (only log presence, not values)
console.log('🔑 Environment variables loaded:', {
  CLAUDE_API_KEY: !!process.env.CLAUDE_API_KEY,
  OPENAI_API_KEY: !!process.env.OPENAI_API_KEY,
  GOOGLE_TRANSLATE_API_KEY: !!process.env.GOOGLE_TRANSLATE_API_KEY,
  AZURE_SPEECH_KEY: !!process.env.AZURE_SPEECH_KEY,
  LIVEKIT_API_KEY: !!process.env.LIVEKIT_API_KEY,
  NODE_ENV: process.env.NODE_ENV
});

// Security middleware (order matters!)
app.set('trust proxy', 1); // Trust first proxy for rate limiting
app.use(helmetConfig); // Security headers
app.use(requestLogger); // Request logging
app.use(compression()); // Gzip compression

// Rate limiting
app.use(generalLimiter); // Apply general rate limiting to all requests

// CORS configuration
const corsOptions = {
  origin: process.env.NODE_ENV === 'production' 
    ? process.env.FRONTEND_URL || false // Set your production URL
    : ['http://localhost:3000', 'http://127.0.0.1:3000'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  optionsSuccessStatus: 200
};
app.use(cors(corsOptions));

// Body parsing middleware (with size limits)
app.use(express.json({ 
  limit: '10mb',
  verify: (req, res, buf) => {
    // Store raw body for webhook signature verification if needed
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ 
  extended: true, 
  limit: '10mb' 
}));

// Input sanitization
app.use(sanitizeInput);

// Serve static files from React build in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/build')));
}

// Importa le routes
// Import route handlers
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const textRoutes = require('./routes/text');
const aiRoutes = require('./routes/ai');
const coursesRoutes = require('./routes/courses');
const letteraturaRoutes = require('./routes/letteratura');
const avatarRoutes = require('./routes/avatar');
const senseiRoutes = require('./routes/sensei');
const senseiLawrenceRoutes = require('./routes/sensei-lawrence');
const registersRoutes = require('./routes/registers');
const dragonRoutes = require('./routes/dragon');
const johnnyRoutes = require('./routes/johnny');
const livekitRoutes = require('./routes/livekit');
const adminStatsRoutes = require('./routes/admin-stats');
const adaptiveTestRoutes = require('./routes/adaptive-test');

// Import authentication middleware
const { authenticateToken, optionalAuth, addInstitutionFilter } = require('./middleware/auth');

console.log('✅ All routes and auth middleware loaded!');

// API health check endpoint
app.get('/api/health', async (req, res) => {
  try {
    const healthStatus = await apiProxy.healthCheck();
    const dbStatus = {
      readable: fs.existsSync(path.join(__dirname, 'db.json')),
      writable: true // We'll assume writable if readable
    };
    
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || '1.0.0',
      environment: process.env.NODE_ENV,
      database: dbStatus,
      externalAPIs: healthStatus
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: 'Health check failed',
      timestamp: new Date().toISOString()
    });
  }
});

// Apply API rate limiting to all API routes
app.use('/api', apiLimiter);

// Mount authentication routes (public access)
app.use('/api/auth', authLimiter, authRoutes);

// Apply authentication and institution filtering to protected routes
app.use('/api/user', authLimiter, authenticateToken, addInstitutionFilter, userRoutes);
app.use('/api/text', authenticateToken, addInstitutionFilter, textRoutes);
app.use('/api/ai', aiLimiter, optionalAuth, aiRoutes); // Allow public access for translate, with rate limiting
app.use('/api/courses', optionalAuth, addInstitutionFilter, coursesRoutes); // Some courses public
app.use('/api/letteratura', optionalAuth, addInstitutionFilter, letteraturaRoutes); // Some literature public
app.use('/api/avatar', uploadLimiter, authenticateToken, addInstitutionFilter, avatarRoutes);
app.use('/api/sensei', aiLimiter, authenticateToken, addInstitutionFilter, senseiRoutes); // AI-powered, authenticated
app.use('/api/sensei-lawrence', aiLimiter, authenticateToken, addInstitutionFilter, senseiLawrenceRoutes);
app.use('/api/registers', optionalAuth, addInstitutionFilter, registersRoutes); // Registri linguistici
app.use('/api/dragon', aiLimiter, optionalAuth, dragonRoutes); // Drago assistente Kaito
app.use('/api/johnny', aiLimiter, optionalAuth, johnnyRoutes); // Johnny Sensei - Maestro di Italiano
app.use('/api/livekit', aiLimiter, optionalAuth, livekitRoutes); // LiveKit per avatar realtime
app.use('/api/admin', optionalAuth, adminStatsRoutes); // Admin API stats (optionalAuth per dev)
app.use('/api/test/adaptive', optionalAuth, adaptiveTestRoutes); // Test adattivo CAT

// Resto del codice uguale...
const getDbData = () => {
  try {
    const data = fs.readFileSync(path.join(__dirname, 'db.json'), 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Errore nella lettura del database:', error);
    return { users: [], texts: [], progress: [] };
  }
};

const saveDbData = (data) => {
  try {
    fs.writeFileSync(
      path.join(__dirname, 'db.json'),
      JSON.stringify(data, null, 2),
      'utf8'
    );
    return true;
  } catch (error) {
    console.error('Errore nella scrittura del database:', error);
    return false;
  }
};

app.locals.db = {
  getData: getDbData,
  saveData: saveDbData,
};

if (process.env.NODE_ENV === 'production') {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/build/index.html'));
  });
}

// 404 handler for API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ 
    error: 'API endpoint not found',
    path: req.originalUrl,
    method: req.method
  });
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Graceful shutdown handling
const server = app.listen(PORT, () => {
  console.log(`🚀 Lingua KAI Server started on port ${PORT}`);
  console.log(`🔒 Security middleware enabled`);
  console.log(`🛡️ Rate limiting active`);
  console.log(`📊 Health check: http://localhost:${PORT}/api/health`);
  
  if (process.env.NODE_ENV === 'development') {
    console.log(`🎭 Avatar API: http://localhost:${PORT}/api/avatar`);
    console.log(`🤖 AI API: http://localhost:${PORT}/api/ai`);
    console.log(`👤 User API: http://localhost:${PORT}/api/user`);
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

module.exports = app; // Export for testing