/**
 * LINGUAKAI - User Routes (BACKEND)
 * Express routes per gestione profilo utente e test
 */

const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const AuthService = require('../services/auth');

// ==========================================
// 👤 USER PROFILE ROUTES
// ==========================================

/**
 * GET /api/user/profile
 * Get current user profile
 */
router.get('/profile', authenticateToken, async (req, res) => {
  try {
    console.log(`👤 [GET PROFILE] User: ${req.user.email}`);

    return res.status(200).json({
      success: true,
      user: req.user,
      profile: req.userProfile
    });

  } catch (error) {
    console.error('❌ [GET PROFILE] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /api/user/profile
 * Update user profile
 */
router.put('/profile', authenticateToken, async (req, res) => {
  try {
    const { full_name, avatar_style, ui_language, ...otherUpdates } = req.body;

    console.log(`📝 [UPDATE PROFILE] User: ${req.user.id}`);

    // Only allow users to update their own profile
    const updates = {
      full_name: full_name || req.userProfile.full_name,
      avatar_style: avatar_style || req.userProfile.avatar_style,
      ui_language: ui_language || req.userProfile.ui_language,
      ...otherUpdates
    };

    // Remove sensitive fields
    delete updates.role;
    delete updates.account_status;

    const updatedProfile = await AuthService.updateUserProfile(req.user.id, updates);

    return res.status(200).json({
      success: true,
      profile: updatedProfile,
      message: 'Profile updated successfully'
    });

  } catch (error) {
    console.error('❌ [UPDATE PROFILE] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ==========================================
// 🎯 TEST ROUTES
// ==========================================

/**
 * POST /api/user/complete-test
 * Mark test as completed
 */
router.post('/complete-test', authenticateToken, async (req, res) => {
  try {
    const { qcer_level, test_results } = req.body;

    console.log(`🎯 [COMPLETE TEST] User: ${req.user.email}, Level: ${qcer_level}`);

    // Only students can complete test
    if (req.userProfile.role !== 'student') {
      return res.status(403).json({
        success: false,
        error: 'Only students can complete the test'
      });
    }

    // Update profile with test completion
    const updatedProfile = await AuthService.updateUserProfile(req.user.id, {
      current_level: qcer_level || 'A1',
      belt_level: 1, // Start at white belt
      belt_color: 'white'
    });

    return res.status(200).json({
      success: true,
      profile: updatedProfile,
      message: 'Test completed successfully'
    });

  } catch (error) {
    console.error('❌ [COMPLETE TEST] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/user/test-status
 * Check if user has completed test
 */
router.get('/test-status', authenticateToken, async (req, res) => {
  try {
    console.log(`🎯 [TEST STATUS] User: ${req.user.email}`);

    // Privileged users bypass test
    if (['teacher', 'admin'].includes(req.userProfile.role)) {
      return res.status(200).json({
        success: true,
        completed: true,
        reason: 'Privileged user (test bypassed)',
        role: req.userProfile.role
      });
    }

    // Check if student has completed test
    const hasLevel = !!req.userProfile.current_level;
    const hasBelt = req.userProfile.belt_level > 0;
    const completed = hasLevel && hasBelt;

    return res.status(200).json({
      success: true,
      completed,
      current_level: req.userProfile.current_level,
      belt_level: req.userProfile.belt_level,
      belt_color: req.userProfile.belt_color
    });

  } catch (error) {
    console.error('❌ [TEST STATUS] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ==========================================
// 🎓 PROGRESS ROUTES
// ==========================================

/**
 * GET /api/user/progress
 * Get user learning progress
 */
router.get('/progress', authenticateToken, async (req, res) => {
  try {
    console.log(`📊 [GET PROGRESS] User: ${req.user.email}`);

    return res.status(200).json({
      success: true,
      profile: req.userProfile,
      metrics: {
        current_level: req.userProfile.current_level,
        belt_level: req.userProfile.belt_level,
        belt_color: req.userProfile.belt_color,
        total_points: req.userProfile.total_points,
        total_study_time: req.userProfile.total_study_time_minutes,
        streak_days: req.userProfile.streak_days
      }
    });

  } catch (error) {
    console.error('❌ [GET PROGRESS] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;