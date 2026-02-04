/**
 * LINGUAKAI - Authentication Routes (BACKEND)
 * Express routes per autenticazione, signup, login, verify
 */

const express = require('express');
const router = express.Router();
const AuthService = require('../services/auth');
const { authenticateToken } = require('../middleware/auth');

// ==========================================
// 🔐 PUBLIC ROUTES (No auth required)
// ==========================================

/**
 * POST /api/auth/signup
 * Create new user account
 */
router.post('/signup', async (req, res) => {
  try {
    const { email, password, full_name, role = 'student' } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email and password are required'
      });
    }

    console.log(`📝 [SIGNUP ROUTE] Email: ${email}, Role: ${role}`);

    // Call AuthService
    const result = await AuthService.signUp({
      email,
      password,
      role,
      fullName: full_name,
      metadata: { full_name }
    });

    // Return success with session data
    return res.status(201).json({
      success: true,
      user: result.user,
      profile: result.profile,
      message: 'User created successfully'
    });

  } catch (error) {
    console.error('❌ [SIGNUP ROUTE] Error:', error.message);
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/auth/login
 * User login with email and password
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email and password are required'
      });
    }

    console.log(`🔐 [LOGIN ROUTE] Email: ${email}`);

    // Call AuthService
    const result = await AuthService.signIn({
      email,
      password
    });

    // Return success with session and profile
    return res.status(200).json({
      success: true,
      user: result.user,
      profile: result.profile,
      session: {
        access_token: result.session.access_token,
        refresh_token: result.session.refresh_token,
        expires_in: result.session.expires_in
      },
      message: 'Login successful'
    });

  } catch (error) {
    console.error('❌ [LOGIN ROUTE] Error:', error.message);
    return res.status(401).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/auth/verify
 * Verify JWT token and return user profile
 */
router.post('/verify', authenticateToken, async (req, res) => {
  try {
    console.log('🔐 [VERIFY ROUTE] Verifying token...');

    // User info is already attached by authenticateToken middleware
    return res.status(200).json({
      success: true,
      user: req.user,
      profile: req.userProfile,
      message: 'Token is valid'
    });

  } catch (error) {
    console.error('❌ [VERIFY ROUTE] Error:', error.message);
    return res.status(401).json({
      success: false,
      error: 'Token verification failed'
    });
  }
});

/**
 * POST /api/auth/logout
 * User logout (invalidate token)
 */
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    console.log(`🚪 [LOGOUT ROUTE] User: ${req.user.email}`);

    // In a real app, you'd invalidate the token (add to blacklist)
    // For now, just acknowledge the logout

    return res.status(200).json({
      success: true,
      message: 'Logout successful'
    });

  } catch (error) {
    console.error('❌ [LOGOUT ROUTE] Error:', error.message);
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/auth/refresh
 * Refresh access token using refresh token
 */
router.post('/refresh', async (req, res) => {
  try {
    const { refresh_token } = req.body;

    if (!refresh_token) {
      return res.status(400).json({
        success: false,
        error: 'Refresh token required'
      });
    }

    console.log('🔄 [REFRESH ROUTE] Refreshing token...');

    // This would call Supabase to refresh the token
    // For now, return error to indicate it needs to be implemented
    return res.status(501).json({
      success: false,
      error: 'Token refresh not yet implemented'
    });

  } catch (error) {
    console.error('❌ [REFRESH ROUTE] Error:', error.message);
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/auth/request-password-reset
 * Request password reset email
 */
router.post('/request-password-reset', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Email is required'
      });
    }

    console.log(`📧 [PASSWORD RESET] Requested for: ${email}`);

    // Call AuthService
    const result = await AuthService.requestPasswordReset(email);

    return res.status(200).json({
      success: true,
      message: 'Password reset email sent',
      ...result
    });

  } catch (error) {
    console.error('❌ [PASSWORD RESET] Error:', error.message);
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// ==========================================
// 📋 ADMIN ROUTES (Requires authentication)
// ==========================================

/**
 * GET /api/auth/users
 * List all users (admin only)
 */
router.get('/users', authenticateToken, async (req, res) => {
  try {
    if (!req.userProfile || req.userProfile.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Admin access required'
      });
    }

    const { role, limit = 50 } = req.query;

    console.log(`📋 [LIST USERS] Role filter: ${role || 'all'}`);

    if (role) {
      const users = await AuthService.listUsersByRole(role, parseInt(limit));
      return res.status(200).json({
        success: true,
        users,
        count: users.length
      });
    }

    return res.status(200).json({
      success: true,
      users: [],
      count: 0,
      message: 'Specify a role to list users'
    });

  } catch (error) {
    console.error('❌ [LIST USERS] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /api/auth/users/:userId/role
 * Change user role (admin only)
 */
router.put('/users/:userId/role', authenticateToken, async (req, res) => {
  try {
    if (!req.userProfile || req.userProfile.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Admin access required'
      });
    }

    const { userId } = req.params;
    const { role } = req.body;

    if (!role) {
      return res.status(400).json({
        success: false,
        error: 'Role is required'
      });
    }

    console.log(`🔄 [CHANGE ROLE] User: ${userId}, New role: ${role}`);

    const updatedUser = await AuthService.changeUserRole(
      userId,
      role,
      req.userProfile
    );

    return res.status(200).json({
      success: true,
      user: updatedUser,
      message: 'User role updated successfully'
    });

  } catch (error) {
    console.error('❌ [CHANGE ROLE] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;