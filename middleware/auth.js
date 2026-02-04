/**
 * Enterprise Authentication Middleware
 * Multi-role, multi-tenant authentication and authorization
 * for LinguaKai educational platform
 */

const AuthService = require('../services/auth');

// ==========================================
// CORE AUTHENTICATION MIDDLEWARE
// ==========================================

/**
 * Extract and verify JWT token from request
 */
const extractToken = (req) => {
  // Check Authorization header first
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  // Check cookies as fallback
  if (req.cookies && req.cookies.access_token) {
    return req.cookies.access_token;
  }

  // Check query parameter as last resort (not recommended for production)
  if (req.query.token) {
    return req.query.token;
  }

  return null;
};

/**
 * Main authentication middleware
 * Verifies token and attaches user/profile to request
 */
const authenticateToken = async (req, res, next) => {
  try {
    const token = extractToken(req);
    
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'NO_TOKEN',
        timestamp: new Date().toISOString()
      });
    }

    // Verify token with Supabase
    const authResult = await AuthService.verifyToken(token);
    
    // Attach user info to request
    req.user = authResult.user;
    req.userProfile = authResult.profile;
    req.token = token;

    console.log(`✅ Authenticated user: ${req.user.email}, role: ${req.userProfile?.role || 'unknown'}`);
    
    next();
  } catch (error) {
    console.error('❌ Authentication failed:', error.message);
    
    return res.status(401).json({
      success: false,
      error: 'Invalid or expired token',
      code: 'AUTH_FAILED',
      timestamp: new Date().toISOString()
    });
  }
};

/**
 * Optional authentication - continues even without token
 * Useful for public endpoints that have optional user features
 */
const optionalAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    
    if (token) {
      try {
        const authResult = await AuthService.verifyToken(token);
        req.user = authResult.user;
        req.userProfile = authResult.profile;
        req.token = token;
        
        console.log(`✅ Optional auth - user: ${req.user.email}`);
      } catch (error) {
        // Token exists but is invalid - ignore and continue as unauthenticated
        console.log(`⚠️ Optional auth - invalid token ignored`);
      }
    }
    
    next();
  } catch (error) {
    // Never block on optional auth
    next();
  }
};

// ==========================================
// ROLE-BASED AUTHORIZATION MIDDLEWARE
// ==========================================

/**
 * Require specific role or higher
 */
const requireRole = (requiredRole) => {
  return (req, res, next) => {
    if (!req.userProfile) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'NOT_AUTHENTICATED',
        timestamp: new Date().toISOString()
      });
    }

    if (!AuthService.hasRole(req.userProfile, requiredRole)) {
      return res.status(403).json({
        success: false,
        error: `Access denied. Required role: ${requiredRole}`,
        code: 'INSUFFICIENT_ROLE',
        userRole: req.userProfile.role,
        requiredRole: requiredRole,
        timestamp: new Date().toISOString()
      });
    }

    console.log(`✅ Role check passed: ${req.userProfile.role} >= ${requiredRole}`);
    next();
  };
};

/**
 * Require student role
 */
const requireStudent = requireRole('student');

/**
 * Require teacher role or higher
 */
const requireTeacher = requireRole('teacher');

/**
 * Require admin role or higher
 */
const requireAdmin = requireRole('admin');

/**
 * Require super admin role
 */
const requireSuperAdmin = requireRole('super_admin');

// ==========================================
// INSTITUTION-BASED AUTHORIZATION
// ==========================================

/**
 * Require access to specific institution
 * Institution ID can come from URL params, body, or query
 */
const requireInstitutionAccess = (institutionIdParam = 'institutionId') => {
  return (req, res, next) => {
    if (!req.userProfile) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'NOT_AUTHENTICATED',
        timestamp: new Date().toISOString()
      });
    }

    // Extract institution ID from request
    const institutionId = req.params[institutionIdParam] || 
                         req.body[institutionIdParam] || 
                         req.query[institutionIdParam];

    if (!institutionId) {
      return res.status(400).json({
        success: false,
        error: `Institution ID required in ${institutionIdParam}`,
        code: 'MISSING_INSTITUTION_ID',
        timestamp: new Date().toISOString()
      });
    }

    if (!AuthService.canAccessInstitution(req.userProfile, institutionId)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied to this institution',
        code: 'INSTITUTION_ACCESS_DENIED',
        userInstitution: req.userProfile.institution_id,
        requestedInstitution: institutionId,
        timestamp: new Date().toISOString()
      });
    }

    // Add institution ID to request for convenience
    req.institutionId = institutionId;
    
    console.log(`✅ Institution access granted: ${req.userProfile.role} accessing ${institutionId}`);
    next();
  };
};

/**
 * Filter data by user's accessible institutions
 * Adds WHERE clauses to database queries automatically
 */
const addInstitutionFilter = (req, res, next) => {
  if (!req.userProfile) {
    return next(); // Let other middleware handle authentication
  }

  const accessibleInstitutions = AuthService.getAccessibleInstitutions(req.userProfile);
  
  // Add institution filter to request context
  req.institutionFilter = {
    institutions: accessibleInstitutions,
    isSuperAdmin: req.userProfile.role === 'super_admin',
    userInstitutionId: req.userProfile.institution_id
  };

  console.log(`✅ Institution filter applied for ${req.userProfile.role}: ${accessibleInstitutions}`);
  next();
};

// ==========================================
// MFA MIDDLEWARE (For Sensitive Operations)
// ==========================================

/**
 * Require MFA verification for sensitive operations
 */
const requireMFA = async (req, res, next) => {
  try {
    if (!req.userProfile) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'NOT_AUTHENTICATED',
        timestamp: new Date().toISOString()
      });
    }

    // Check if user has MFA enabled (required for teachers/admins)
    if (['teacher', 'admin', 'super_admin'].includes(req.userProfile.role)) {
      if (!req.userProfile.mfa_enabled) {
        return res.status(403).json({
          success: false,
          error: 'MFA setup required for this role',
          code: 'MFA_REQUIRED',
          setupUrl: '/auth/mfa/setup',
          timestamp: new Date().toISOString()
        });
      }

      // Check MFA token in request
      const mfaToken = req.headers['x-mfa-token'] || req.body.mfaToken;
      
      if (!mfaToken) {
        return res.status(403).json({
          success: false,
          error: 'MFA token required',
          code: 'MFA_TOKEN_REQUIRED',
          timestamp: new Date().toISOString()
        });
      }

      // Verify MFA token
      try {
        await AuthService.verifyMFA(req.user.id, mfaToken);
        console.log(`✅ MFA verified for user: ${req.user.email}`);
      } catch (error) {
        return res.status(403).json({
          success: false,
          error: 'Invalid MFA token',
          code: 'INVALID_MFA_TOKEN',
          timestamp: new Date().toISOString()
        });
      }
    }

    next();
  } catch (error) {
    console.error('❌ MFA middleware error:', error);
    return res.status(500).json({
      success: false,
      error: 'MFA verification failed',
      code: 'MFA_ERROR',
      timestamp: new Date().toISOString()
    });
  }
};

// ==========================================
// UTILITY MIDDLEWARE
// ==========================================

/**
 * Check if user owns resource
 * Compares user ID with resource owner field
 */
const requireOwnership = (ownerField = 'user_id') => {
  return (req, res, next) => {
    if (!req.userProfile) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'NOT_AUTHENTICATED',
        timestamp: new Date().toISOString()
      });
    }

    // Super admins can access everything
    if (req.userProfile.role === 'super_admin') {
      return next();
    }

    // Extract owner ID from request body or params
    const resourceOwnerId = req.body[ownerField] || 
                           req.params[ownerField] || 
                           req.query[ownerField];

    if (resourceOwnerId && resourceOwnerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        error: 'Access denied - not resource owner',
        code: 'NOT_RESOURCE_OWNER',
        timestamp: new Date().toISOString()
      });
    }

    next();
  };
};

/**
 * Log authentication events for audit trail
 */
const auditAuth = (action = 'access') => {
  return (req, res, next) => {
    if (req.userProfile) {
      console.log(`📋 Audit: ${req.userProfile.role} ${req.user.email} - ${action} - ${req.method} ${req.originalUrl}`);
      
      // In production, this would write to audit_logs table
      // await DatabaseService.createAuditLog({
      //   user_id: req.user.id,
      //   action: action,
      //   entity_type: 'api_access',
      //   ip_address: req.ip,
      //   user_agent: req.get('User-Agent')
      // });
    }
    
    next();
  };
};

// ==========================================
// ERROR HANDLING
// ==========================================

/**
 * Handle authentication errors gracefully
 */
const handleAuthError = (error, req, res, next) => {
  if (error.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      error: 'Invalid token format',
      code: 'INVALID_TOKEN',
      timestamp: new Date().toISOString()
    });
  }

  if (error.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      error: 'Token has expired',
      code: 'TOKEN_EXPIRED',
      timestamp: new Date().toISOString()
    });
  }

  // Pass other errors to general error handler
  next(error);
};

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  // Core authentication
  authenticateToken,
  optionalAuth,
  extractToken,
  
  // Role-based authorization
  requireRole,
  requireStudent,
  requireTeacher,
  requireAdmin,
  requireSuperAdmin,
  
  // Institution-based authorization
  requireInstitutionAccess,
  addInstitutionFilter,
  
  // MFA
  requireMFA,
  
  // Utility
  requireOwnership,
  auditAuth,
  
  // Error handling
  handleAuthError
};