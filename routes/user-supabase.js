/**
 * User Routes - Updated for Supabase Database
 * 
 * This file demonstrates how to migrate from JSON-based routes 
 * to Supabase database operations.
 */

const express = require('express');
const router = express.Router();
const { databaseService } = require('../services/database');

// ===========================================
// USER PROFILE ROUTES
// ===========================================

/**
 * GET /api/user/profile/:userId - Get user profile
 */
router.get('/profile/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    if (!userId) {
      return res.status(400).json({ 
        error: 'User ID is required' 
      });
    }

    const profile = await databaseService.getUserProfile(userId);
    
    if (!profile) {
      return res.status(404).json({ 
        error: 'User profile not found' 
      });
    }

    // Remove sensitive fields
    delete profile.email_verified;
    delete profile.account_status;
    
    res.json({
      success: true,
      data: profile
    });

  } catch (error) {
    console.error('Error getting user profile:', error);
    res.status(500).json({ 
      error: 'Failed to get user profile',
      message: error.message 
    });
  }
});

/**
 * PUT /api/user/profile/:userId - Update user profile
 */
router.put('/profile/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const updateData = req.body;

    if (!userId) {
      return res.status(400).json({ 
        error: 'User ID is required' 
      });
    }

    // Validate required fields
    if (updateData.current_level && !['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(updateData.current_level)) {
      return res.status(400).json({ 
        error: 'Invalid level. Must be A1, A2, B1, B2, C1, or C2' 
      });
    }

    // Prepare update data (only allow certain fields to be updated by users)
    const allowedFields = [
      'full_name',
      'display_name', 
      'current_level',
      'target_level',
      'native_language',
      'mother_language',
      'is_nai',
      'avatar_style',
      'ui_language',
      'pronunciation_accent'
    ];

    const filteredData = {};
    Object.keys(updateData).forEach(key => {
      if (allowedFields.includes(key)) {
        filteredData[key] = updateData[key];
      }
    });

    // Add metadata
    filteredData.id = userId;
    filteredData.updated_at = new Date().toISOString();
    filteredData.last_activity_date = new Date().toISOString().split('T')[0];

    // Update profile
    const updatedProfile = await databaseService.upsertUserProfile(filteredData);

    // Log the update for audit
    await databaseService.logAuditEvent(
      userId,
      'UPDATE',
      'user_profile',
      userId,
      null, // We don't have old values in this example
      filteredData
    );

    res.json({
      success: true,
      data: updatedProfile,
      message: 'Profile updated successfully'
    });

  } catch (error) {
    console.error('Error updating user profile:', error);
    res.status(500).json({ 
      error: 'Failed to update user profile',
      message: error.message 
    });
  }
});

/**
 * GET /api/user/progress/:userId - Get user's learning progress
 */
router.get('/progress/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    if (!userId) {
      return res.status(400).json({ 
        error: 'User ID is required' 
      });
    }

    const progress = await databaseService.getAllStudentProgress(userId);

    // Calculate summary statistics
    const summary = {
      total_lessons: progress.length,
      completed_lessons: progress.filter(p => p.status === 'completed').length,
      in_progress_lessons: progress.filter(p => p.status === 'in_progress').length,
      average_score: 0,
      total_time_spent: 0,
      last_activity: null
    };

    if (progress.length > 0) {
      const scores = progress.filter(p => p.score !== null).map(p => p.score);
      summary.average_score = scores.length > 0 
        ? scores.reduce((a, b) => a + b, 0) / scores.length 
        : 0;
      
      summary.total_time_spent = progress.reduce((total, p) => total + (p.time_spent_minutes || 0), 0);
      summary.last_activity = progress[0]?.last_attempt;
    }

    res.json({
      success: true,
      data: {
        summary,
        progress_records: progress
      }
    });

  } catch (error) {
    console.error('Error getting user progress:', error);
    res.status(500).json({ 
      error: 'Failed to get user progress',
      message: error.message 
    });
  }
});

/**
 * POST /api/user/progress - Save learning progress
 */
router.post('/progress', async (req, res) => {
  try {
    const {
      student_id,
      lesson_id,
      lesson_type = 'general',
      score,
      max_score = 100,
      time_spent_minutes = 0,
      status = 'completed',
      correct_answers,
      total_questions,
      mistakes = [],
      ai_feedback
    } = req.body;

    // Validate required fields
    if (!student_id || !lesson_id) {
      return res.status(400).json({ 
        error: 'Student ID and Lesson ID are required' 
      });
    }

    // Calculate progress percentage
    const progress_percentage = max_score > 0 ? Math.round((score / max_score) * 100) : 0;

    const progressData = {
      student_id,
      lesson_id,
      lesson_type,
      status,
      progress_percentage,
      score: parseFloat(score) || null,
      max_score: parseFloat(max_score),
      time_spent_minutes: parseInt(time_spent_minutes) || 0,
      correct_answers: parseInt(correct_answers) || null,
      total_questions: parseInt(total_questions) || null,
      mistakes: Array.isArray(mistakes) ? mistakes : [],
      ai_feedback,
      completed_at: status === 'completed' ? new Date().toISOString() : null
    };

    const savedProgress = await databaseService.saveStudentProgress(progressData);

    // Update user's last activity
    await databaseService.upsertUserProfile({
      id: student_id,
      last_activity_date: new Date().toISOString().split('T')[0],
      total_study_time_minutes: time_spent_minutes // This should be accumulated
    });

    res.json({
      success: true,
      data: savedProgress,
      message: 'Progress saved successfully'
    });

  } catch (error) {
    console.error('Error saving progress:', error);
    res.status(500).json({ 
      error: 'Failed to save progress',
      message: error.message 
    });
  }
});

// ===========================================
// COURSE ENROLLMENT ROUTES  
// ===========================================

/**
 * GET /api/user/enrollments/:userId - Get user's course enrollments
 */
router.get('/enrollments/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    const enrollments = await databaseService.getStudentEnrollments(userId);

    res.json({
      success: true,
      data: enrollments
    });

  } catch (error) {
    console.error('Error getting enrollments:', error);
    res.status(500).json({ 
      error: 'Failed to get enrollments',
      message: error.message 
    });
  }
});

/**
 * POST /api/user/enroll - Enroll user in course
 */
router.post('/enroll', async (req, res) => {
  try {
    const { student_id, course_id } = req.body;

    if (!student_id || !course_id) {
      return res.status(400).json({ 
        error: 'Student ID and Course ID are required' 
      });
    }

    // Check if course exists and is published
    const course = await databaseService.getCourse(course_id);
    if (!course || course.status !== 'published') {
      return res.status(404).json({ 
        error: 'Course not found or not available' 
      });
    }

    const enrollment = await databaseService.enrollStudentInCourse(student_id, course_id);

    // Log enrollment for audit
    await databaseService.logAuditEvent(
      student_id,
      'ENROLL',
      'course',
      course_id,
      null,
      { course_title: course.title }
    );

    res.json({
      success: true,
      data: enrollment,
      message: `Successfully enrolled in ${course.title}`
    });

  } catch (error) {
    console.error('Error enrolling user:', error);
    
    // Handle duplicate enrollment
    if (error.message.includes('duplicate')) {
      return res.status(409).json({ 
        error: 'User is already enrolled in this course' 
      });
    }

    res.status(500).json({ 
      error: 'Failed to enroll user',
      message: error.message 
    });
  }
});

// ===========================================
// AVATAR ROUTES
// ===========================================

/**
 * GET /api/user/avatars/:userId - Get user's avatars
 */
router.get('/avatars/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    const avatars = await databaseService.getUserAvatars(userId);

    res.json({
      success: true,
      data: avatars
    });

  } catch (error) {
    console.error('Error getting user avatars:', error);
    res.status(500).json({ 
      error: 'Failed to get user avatars',
      message: error.message 
    });
  }
});

/**
 * POST /api/user/avatar - Save new user avatar
 */
router.post('/avatar', async (req, res) => {
  try {
    const {
      user_id,
      avatar_url,
      style = 'classic',
      level,
      prompt,
      prediction_id,
      generation_cost = 0.001
    } = req.body;

    if (!user_id || !avatar_url) {
      return res.status(400).json({ 
        error: 'User ID and avatar URL are required' 
      });
    }

    const avatarData = {
      user_id,
      avatar_url,
      thumbnail_url: avatar_url, // Same for now
      style,
      level,
      prompt,
      prediction_id,
      generation_cost: parseFloat(generation_cost),
      provider: 'replicate',
      created_at: new Date().toISOString()
    };

    const savedAvatar = await databaseService.saveUserAvatar(avatarData);

    res.json({
      success: true,
      data: savedAvatar,
      message: 'Avatar saved successfully'
    });

  } catch (error) {
    console.error('Error saving avatar:', error);
    res.status(500).json({ 
      error: 'Failed to save avatar',
      message: error.message 
    });
  }
});

// ===========================================
// ADMIN ROUTES (Role-based access)
// ===========================================

/**
 * GET /api/user/all - Get all users (admin only)
 */
router.get('/all', async (req, res) => {
  try {
    // TODO: Add role-based middleware to check if user is admin
    
    const filters = {};
    
    // Apply query filters
    if (req.query.role) filters.role = req.query.role;
    if (req.query.institution) filters.institution = req.query.institution;
    if (req.query.level) filters.level = req.query.level;

    const users = await databaseService.getAllUsers(filters);

    res.json({
      success: true,
      data: users,
      count: users.length
    });

  } catch (error) {
    console.error('Error getting all users:', error);
    res.status(500).json({ 
      error: 'Failed to get users',
      message: error.message 
    });
  }
});

/**
 * GET /api/user/analytics - Get user analytics (admin/teacher only)
 */
router.get('/analytics', async (req, res) => {
  try {
    // TODO: Add role-based middleware
    
    const filters = {};
    if (req.query.institution) filters.institution = req.query.institution;
    if (req.query.level) filters.level = req.query.level;

    const analytics = await databaseService.getProgressAnalytics(filters);
    
    // Calculate summary statistics
    const summary = {
      total_students: new Set(analytics.map(a => a.student_id)).size,
      total_activities: analytics.length,
      average_score: analytics.length > 0 
        ? analytics.reduce((sum, a) => sum + (a.score || 0), 0) / analytics.length 
        : 0,
      completion_rate: analytics.length > 0
        ? (analytics.filter(a => a.status === 'completed').length / analytics.length) * 100
        : 0
    };

    res.json({
      success: true,
      data: {
        summary,
        details: analytics
      }
    });

  } catch (error) {
    console.error('Error getting analytics:', error);
    res.status(500).json({ 
      error: 'Failed to get analytics',
      message: error.message 
    });
  }
});

module.exports = router;