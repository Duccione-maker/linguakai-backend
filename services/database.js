/**
 * Database Service - Supabase Integration
 * 
 * This service replaces the JSON-based database operations
 * with proper PostgreSQL queries via Supabase.
 */

const { createClient } = require('@supabase/supabase-js');

class DatabaseService {
  constructor() {
    // Initialize Supabase client
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

    if (!supabaseUrl) {
      throw new Error('REACT_APP_SUPABASE_URL is required');
    }

    // Check if service key is a valid key (not placeholder)
    const isValidServiceKey = supabaseServiceKey &&
      supabaseServiceKey !== 'REPLACE_WITH_YOUR_SERVICE_ROLE_KEY' &&
      supabaseServiceKey.startsWith('eyJ');

    // Use service role key for server-side operations, fallback to anon key
    const keyToUse = isValidServiceKey ? supabaseServiceKey : supabaseAnonKey;

    this.supabase = createClient(
      supabaseUrl,
      keyToUse,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    );

    console.log(`✅ Database service initialized with Supabase (using ${isValidServiceKey ? 'service_role' : 'anon'} key)`);
  }

  // ===========================================
  // USER PROFILE OPERATIONS
  // ===========================================

  /**
   * Get user profile by ID
   */
  async getUserProfile(userId) {
    const { data, error } = await this.supabase
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`Failed to get user profile: ${error.message}`);
    }

    return data;
  }

  /**
   * Create or update user profile
   */
  async upsertUserProfile(profileData) {
    const { data, error } = await this.supabase
      .from('user_profiles')
      .upsert(profileData, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to upsert user profile: ${error.message}`);
    }

    return data;
  }

  /**
   * Get all users (admin only)
   */
  async getAllUsers(filters = {}) {
    let query = this.supabase
      .from('user_profiles')
      .select('*');

    // Apply filters
    if (filters.role) {
      query = query.eq('role', filters.role);
    }
    if (filters.institution) {
      query = query.eq('institution', filters.institution);
    }
    if (filters.level) {
      query = query.eq('current_level', filters.level);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to get users: ${error.message}`);
    }

    return data || [];
  }

  // ===========================================
  // STUDENT PROGRESS OPERATIONS
  // ===========================================

  /**
   * Save student progress
   */
  async saveStudentProgress(progressData) {
    const { data, error } = await this.supabase
      .from('student_progress')
      .upsert(progressData, { onConflict: 'student_id,lesson_id' })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to save progress: ${error.message}`);
    }

    return data;
  }

  /**
   * Get student progress by lesson
   */
  async getStudentProgress(studentId, lessonId) {
    const { data, error } = await this.supabase
      .from('student_progress')
      .select('*')
      .eq('student_id', studentId)
      .eq('lesson_id', lessonId)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`Failed to get student progress: ${error.message}`);
    }

    return data;
  }

  /**
   * Get all progress for a student
   */
  async getAllStudentProgress(studentId) {
    const { data, error } = await this.supabase
      .from('student_progress')
      .select('*')
      .eq('student_id', studentId)
      .order('last_attempt', { ascending: false });

    if (error) {
      throw new Error(`Failed to get student progress: ${error.message}`);
    }

    return data || [];
  }

  /**
   * Get progress analytics for teacher dashboard
   */
  async getProgressAnalytics(filters = {}) {
    let query = this.supabase
      .from('student_progress')
      .select(`
        *,
        user_profiles!student_id (
          full_name,
          current_level,
          institution
        )
      `);

    // Apply filters
    if (filters.institution) {
      query = query.eq('user_profiles.institution', filters.institution);
    }
    if (filters.level) {
      query = query.eq('user_profiles.current_level', filters.level);
    }
    if (filters.lesson_type) {
      query = query.eq('lesson_type', filters.lesson_type);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`Failed to get progress analytics: ${error.message}`);
    }

    return data || [];
  }

  // ===========================================
  // COURSE OPERATIONS
  // ===========================================

  /**
   * Get all courses
   */
  async getCourses(filters = {}) {
    let query = this.supabase
      .from('courses')
      .select(`
        *,
        course_categories (
          name,
          icon,
          color
        ),
        user_profiles!author_id (
          full_name,
          username
        )
      `);

    // Apply filters
    if (filters.status) {
      query = query.eq('status', filters.status);
    }
    if (filters.level) {
      query = query.eq('level', filters.level);
    }
    if (filters.category_id) {
      query = query.eq('category_id', filters.category_id);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to get courses: ${error.message}`);
    }

    return data || [];
  }

  /**
   * Get single course by ID
   */
  async getCourse(courseId) {
    const { data, error } = await this.supabase
      .from('courses')
      .select(`
        *,
        course_categories (
          name,
          icon,
          color
        ),
        user_profiles!author_id (
          full_name,
          username
        )
      `)
      .eq('id', courseId)
      .single();

    if (error) {
      throw new Error(`Failed to get course: ${error.message}`);
    }

    return data;
  }

  /**
   * Create or update course
   */
  async upsertCourse(courseData) {
    const { data, error } = await this.supabase
      .from('courses')
      .upsert(courseData, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to upsert course: ${error.message}`);
    }

    return data;
  }

  /**
   * Get course categories
   */
  async getCourseCategories() {
    const { data, error } = await this.supabase
      .from('course_categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (error) {
      throw new Error(`Failed to get course categories: ${error.message}`);
    }

    return data || [];
  }

  // ===========================================
  // COURSE ENROLLMENT OPERATIONS
  // ===========================================

  /**
   * Enroll student in course
   */
  async enrollStudentInCourse(studentId, courseId) {
    const enrollmentData = {
      student_id: studentId,
      course_id: courseId,
      enrolled_at: new Date().toISOString()
    };

    const { data, error } = await this.supabase
      .from('course_enrollments')
      .upsert(enrollmentData, { onConflict: 'student_id,course_id' })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to enroll student: ${error.message}`);
    }

    return data;
  }

  /**
   * Get student enrollments
   */
  async getStudentEnrollments(studentId) {
    const { data, error } = await this.supabase
      .from('course_enrollments')
      .select(`
        *,
        courses (
          title,
          level,
          duration_hours,
          course_categories (name, icon)
        )
      `)
      .eq('student_id', studentId)
      .order('enrolled_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to get student enrollments: ${error.message}`);
    }

    return data || [];
  }

  /**
   * Update enrollment progress
   */
  async updateEnrollmentProgress(studentId, courseId, progressData) {
    const { data, error } = await this.supabase
      .from('course_enrollments')
      .update({
        ...progressData,
        last_accessed: new Date().toISOString()
      })
      .eq('student_id', studentId)
      .eq('course_id', courseId)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to update enrollment progress: ${error.message}`);
    }

    return data;
  }

  // ===========================================
  // LITERARY TEXTS OPERATIONS
  // ===========================================

  /**
   * Get literary texts
   */
  async getLiteraryTexts(filters = {}) {
    let query = this.supabase
      .from('literary_texts')
      .select(`
        *,
        literature_categories (name, color),
        literature_authors (name, nationality)
      `);

    // Apply filters
    if (filters.status) {
      query = query.eq('status', filters.status);
    }
    if (filters.level) {
      query = query.eq('level', filters.level);
    }
    if (filters.category_id) {
      query = query.eq('category_id', filters.category_id);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to get literary texts: ${error.message}`);
    }

    return data || [];
  }

  /**
   * Get single literary text
   */
  async getLiteraryText(textId) {
    const { data, error } = await this.supabase
      .from('literary_texts')
      .select(`
        *,
        literature_categories (name, color),
        literature_authors (name, nationality, biography)
      `)
      .eq('id', textId)
      .single();

    if (error) {
      throw new Error(`Failed to get literary text: ${error.message}`);
    }

    return data;
  }

  /**
   * Save reading progress
   */
  async saveReadingProgress(progressData) {
    const { data, error } = await this.supabase
      .from('reading_progress')
      .upsert(progressData, { onConflict: 'student_id,text_id' })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to save reading progress: ${error.message}`);
    }

    return data;
  }

  /**
   * Get reading progress
   */
  async getReadingProgress(studentId, textId) {
    const { data, error } = await this.supabase
      .from('reading_progress')
      .select('*')
      .eq('student_id', studentId)
      .eq('text_id', textId)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`Failed to get reading progress: ${error.message}`);
    }

    return data;
  }

  // ===========================================
  // AVATAR OPERATIONS
  // ===========================================

  /**
   * Save user avatar
   */
  async saveUserAvatar(avatarData) {
    // First deactivate other avatars
    await this.supabase
      .from('user_avatars')
      .update({ is_primary: false })
      .eq('user_id', avatarData.user_id);

    // Set new avatar as primary
    avatarData.is_primary = true;
    avatarData.is_active = true;

    const { data, error } = await this.supabase
      .from('user_avatars')
      .insert(avatarData)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to save avatar: ${error.message}`);
    }

    return data;
  }

  /**
   * Get user avatars
   */
  async getUserAvatars(userId) {
    const { data, error } = await this.supabase
      .from('user_avatars')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to get user avatars: ${error.message}`);
    }

    return data || [];
  }

  // ===========================================
  // SYSTEM OPERATIONS
  // ===========================================

  /**
   * Get system settings
   */
  async getSystemSetting(key) {
    const { data, error } = await this.supabase
      .from('system_settings')
      .select('value')
      .eq('key', key)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`Failed to get system setting: ${error.message}`);
    }

    return data?.value;
  }

  /**
   * Set system setting
   */
  async setSystemSetting(key, value, description = null) {
    const { data, error } = await this.supabase
      .from('system_settings')
      .upsert({
        key,
        value,
        description,
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to set system setting: ${error.message}`);
    }

    return data;
  }

  /**
   * Log audit event
   */
  async logAuditEvent(userId, action, entityType, entityId, oldValues = null, newValues = null, metadata = {}) {
    const auditData = {
      user_id: userId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      old_values: oldValues,
      new_values: newValues,
      ip_address: metadata.ip_address,
      user_agent: metadata.user_agent,
      created_at: new Date().toISOString()
    };

    const { error } = await this.supabase
      .from('audit_logs')
      .insert(auditData);

    if (error) {
      // Don't throw error for audit logs to avoid breaking main functionality
      console.error('Failed to log audit event:', error.message);
    }
  }

  // ===========================================
  // UTILITY METHODS
  // ===========================================

  /**
   * Test database connection
   */
  async testConnection() {
    try {
      const { data, error } = await this.supabase
        .from('system_settings')
        .select('key')
        .limit(1);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Database connection test failed:', error.message);
      return false;
    }
  }

  /**
   * Get database statistics
   */
  async getStatistics() {
    const stats = {};

    // Get user counts
    const { count: userCount } = await this.supabase
      .from('user_profiles')
      .select('id', { count: 'exact', head: true });
    stats.users = userCount || 0;

    // Get course counts
    const { count: courseCount } = await this.supabase
      .from('courses')
      .select('id', { count: 'exact', head: true });
    stats.courses = courseCount || 0;

    // Get progress records
    const { count: progressCount } = await this.supabase
      .from('student_progress')
      .select('id', { count: 'exact', head: true });
    stats.progress_records = progressCount || 0;

    // Get enrollment counts
    const { count: enrollmentCount } = await this.supabase
      .from('course_enrollments')
      .select('id', { count: 'exact', head: true });
    stats.enrollments = enrollmentCount || 0;

    return stats;
  }
}

// Singleton instance
const databaseService = new DatabaseService();

module.exports = { DatabaseService, databaseService };