#!/usr/bin/env node

/**
 * LinguaKai Platform - JSON to PostgreSQL Migration Script
 * 
 * This script migrates data from the current db.json file to PostgreSQL via Supabase.
 * It handles all data transformation and maintains referential integrity.
 */

const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// Load environment variables from multiple locations
require('dotenv').config({ path: path.join(__dirname, '../../.env') }); // Root .env
require('dotenv').config({ path: path.join(__dirname, '../.env') });     // Server .env

// Initialize Supabase client
const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY; // Preferred for migration
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

console.log('🔐 Checking Supabase credentials...');
console.log('   Supabase URL:', supabaseUrl ? '✅ Found' : '❌ Missing');
console.log('   Service Key:', supabaseServiceKey ? '✅ Found (preferred)' : '⚠️ Missing');
console.log('   Anon Key:', supabaseAnonKey ? '✅ Found' : '❌ Missing');

if (!supabaseUrl || (!supabaseServiceKey && !supabaseAnonKey)) {
  console.error('\n❌ Missing Supabase configuration. Please add to server/.env:');
  console.error('   REACT_APP_SUPABASE_URL="https://your-project.supabase.co"');
  console.error('   REACT_APP_SUPABASE_ANON_KEY="your-anon-key"');
  console.error('\n💡 Get these from your Supabase dashboard > Settings > API');
  process.exit(1);
}

// Use service key if available (bypasses RLS), otherwise anon key
const supabaseKey = supabaseServiceKey || supabaseAnonKey;
const usingServiceKey = !!supabaseServiceKey;

console.log(`\n🔑 Using ${usingServiceKey ? 'Service Role' : 'Anonymous'} key for migration`);
if (!usingServiceKey) {
  console.log('⚠️  Without service key, migration may be limited by RLS policies');
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false }
});

// Load JSON data
const dbJsonPath = path.join(__dirname, '../db.json');
let jsonData;

try {
  const jsonContent = fs.readFileSync(dbJsonPath, 'utf8');
  jsonData = JSON.parse(jsonContent);
  console.log('✅ Successfully loaded db.json');
} catch (error) {
  console.error('❌ Failed to load db.json:', error.message);
  process.exit(1);
}

/**
 * Migration class to handle the data transfer
 */
class MigrationManager {
  constructor() {
    this.migrationStats = {
      users: 0,
      progress: 0,
      courses: 0,
      enrollments: 0,
      texts: 0,
      avatars: 0,
      categories: 0,
      authors: 0,
      reviews: 0,
      errors: []
    };
  }

  /**
   * Run the complete migration process
   */
  async runMigration() {
    console.log('🚀 Starting migration from JSON to PostgreSQL...\n');
    
    try {
      // Test connection
      await this.testConnection();
      
      // Create default admin user if needed
      await this.createDefaultAdmin();
      
      // Migrate in dependency order
      await this.migrateCourseCategories();
      await this.migrateLiteratureCategories();
      await this.migrateLiteratureAuthors();
      await this.migrateUsers();
      await this.migrateCourses();
      await this.migrateLiteraryTexts();
      await this.migrateStudentProgress();
      await this.migrateCourseEnrollments();
      await this.migrateReadingProgress();
      await this.migrateTextReviews();
      await this.migrateUserAvatars();
      
      // Summary
      this.printMigrationSummary();
      
    } catch (error) {
      console.error('❌ Migration failed:', error.message);
      console.error(error.stack);
      process.exit(1);
    }
  }

  /**
   * Test Supabase connection
   */
  async testConnection() {
    try {
      const { data, error } = await supabase.from('system_settings').select('key').limit(1);
      if (error) throw error;
      console.log('✅ Supabase connection successful');
    } catch (error) {
      throw new Error(`Supabase connection failed: ${error.message}`);
    }
  }

  /**
   * Create a default admin user for the migration
   */
  async createDefaultAdmin() {
    console.log('👤 Creating default admin user...');
    
    const adminData = {
      id: '00000000-0000-0000-0000-000000000001', // Fixed UUID for admin
      username: 'admin',
      full_name: 'Sistema Amministratore',
      display_name: 'Admin',
      role: 'admin',
      current_level: 'C2',
      email_verified: true,
      account_status: 'active',
      created_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('user_profiles')
      .upsert(adminData, { onConflict: 'id' });

    if (error) {
      console.warn('⚠️ Could not create admin user (may already exist):', error.message);
    } else {
      console.log('✅ Default admin user created/updated');
    }
  }

  /**
   * Migrate course categories
   */
  async migrateCourseCategories() {
    console.log('📚 Migrating course categories...');
    
    if (!jsonData.course_categories?.length) {
      console.log('   No course categories to migrate');
      return;
    }

    for (const category of jsonData.course_categories) {
      try {
        const categoryData = {
          id: category.id,
          name: category.name,
          slug: this.createSlug(category.name),
          description: category.description,
          icon: category.icon,
          sort_order: category.sort_order || 0,
          is_active: category.is_active !== false
        };

        const { error } = await supabase
          .from('course_categories')
          .upsert(categoryData, { onConflict: 'id' });

        if (error) throw error;
        this.migrationStats.categories++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Course category ${category.name}: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.categories} course categories`);
  }

  /**
   * Migrate literature categories
   */
  async migrateLiteratureCategories() {
    console.log('📖 Migrating literature categories...');
    
    if (!jsonData.literature_categories?.length) {
      console.log('   No literature categories to migrate');
      return;
    }

    let count = 0;
    for (const category of jsonData.literature_categories) {
      try {
        const categoryData = {
          id: category.id,
          name: category.name,
          description: category.description,
          color: category.color || '#3B82F6'
        };

        const { error } = await supabase
          .from('literature_categories')
          .upsert(categoryData, { onConflict: 'id' });

        if (error) throw error;
        count++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Literature category ${category.name}: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${count} literature categories`);
  }

  /**
   * Migrate literature authors
   */
  async migrateLiteratureAuthors() {
    console.log('✍️ Migrating literature authors...');
    
    if (!jsonData.literature_authors?.length) {
      console.log('   No literature authors to migrate');
      return;
    }

    let count = 0;
    for (const author of jsonData.literature_authors) {
      try {
        const authorData = {
          id: author.id,
          name: author.name,
          birth_year: author.birth_year,
          death_year: author.death_year,
          nationality: author.nationality,
          biography: author.biography,
          major_works: author.major_works || [],
          literary_movement: author.literary_movement
        };

        const { error } = await supabase
          .from('literature_authors')
          .upsert(authorData, { onConflict: 'id' });

        if (error) throw error;
        count++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Literature author ${author.name}: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${count} literature authors`);
  }

  /**
   * Migrate users from JSON to user_profiles
   */
  async migrateUsers() {
    console.log('👥 Migrating users...');
    
    if (!jsonData.users?.length) {
      console.log('   No users to migrate');
      return;
    }

    for (const user of jsonData.users) {
      try {
        // Generate UUID for user (since JSON uses numeric IDs)
        const userId = this.generateUUIDFromNumber(user.id);
        
        const userData = {
          id: userId,
          username: `student_${user.id}`,
          full_name: user.name || 'Studente',
          display_name: user.name || 'Studente',
          current_level: user.level || 'A1',
          role: 'student',
          email_verified: true,
          account_status: 'active',
          last_login_at: user.lastLogin || null,
          created_at: user.lastUpdate || new Date().toISOString(),
          updated_at: user.lastUpdate || new Date().toISOString()
        };

        const { error } = await supabase
          .from('user_profiles')
          .upsert(userData, { onConflict: 'id' });

        if (error) throw error;
        this.migrationStats.users++;
        
      } catch (error) {
        this.migrationStats.errors.push(`User ${user.name}: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.users} users`);
  }

  /**
   * Migrate courses
   */
  async migrateCourses() {
    console.log('🎓 Migrating courses...');
    
    if (!jsonData.courses?.length) {
      console.log('   No courses to migrate');
      return;
    }

    for (const course of jsonData.courses) {
      try {
        const courseData = {
          id: this.generateUUIDFromNumber(course.id),
          title: course.title,
          slug: this.createSlug(course.title),
          description: course.description,
          level: course.level,
          category_id: this.findCategoryIdByName(course.category),
          learning_objectives: course.learning_objectives ? [course.learning_objectives] : [],
          duration_hours: course.duration_hours,
          file_path: course.file_path,
          file_size: course.file_size,
          file_type: course.file_type,
          author_id: '00000000-0000-0000-0000-000000000001', // Default admin
          author_name: course.author_name,
          status: course.status,
          reviewed_by: course.reviewed_by ? '00000000-0000-0000-0000-000000000001' : null,
          reviewed_at: course.reviewed_at,
          admin_notes: course.admin_notes,
          total_enrollments: course.total_enrollments || 0,
          average_rating: course.average_rating || 0,
          total_ratings: course.total_ratings || 0,
          created_at: course.created_at || new Date().toISOString(),
          updated_at: course.updated_at || new Date().toISOString(),
          published_at: course.published_at
        };

        const { error } = await supabase
          .from('courses')
          .upsert(courseData, { onConflict: 'id' });

        if (error) throw error;
        this.migrationStats.courses++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Course ${course.title}: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.courses} courses`);
  }

  /**
   * Migrate literary texts
   */
  async migrateLiteraryTexts() {
    console.log('📜 Migrating literary texts...');
    
    if (!jsonData.testi_letterari?.length) {
      console.log('   No literary texts to migrate');
      return;
    }

    let count = 0;
    for (const text of jsonData.testi_letterari) {
      try {
        const textData = {
          id: this.generateUUIDFromNumber(text.id),
          title: text.title,
          slug: this.createSlug(text.title),
          author_id: 1, // Default to first author
          year_published: parseInt(text.year) || null,
          period: text.period,
          genre: text.genre,
          level: text.level,
          difficulty_level: text.difficulty_level || 1,
          description: text.description,
          full_text: text.full_text,
          excerpt: text.excerpt,
          literary_analysis: text.literary_analysis,
          main_themes: text.main_themes || [],
          keywords: text.keywords || [],
          target_audience: text.target_audience,
          estimated_reading_time: text.estimated_reading_time,
          word_count: text.word_count,
          language: text.language || 'it',
          region: text.region,
          cultural_context: text.cultural_context,
          discussion_questions: text.discussion_questions || [],
          vocabulary_focus: text.vocabulary_focus || [],
          exercises: text.exercises || [],
          multimedia_resources: text.multimedia_resources || [],
          category_id: 1, // Default category
          related_texts: [],
          tags: text.tags || [],
          difficulty_indicators: text.difficulty_indicators || {},
          accessibility: text.accessibility || {},
          status: text.status || 'approved',
          created_by: text.created_by || 'system',
          created_at: text.created_at || new Date().toISOString(),
          updated_at: text.updated_at || new Date().toISOString()
        };

        const { error } = await supabase
          .from('literary_texts')
          .upsert(textData, { onConflict: 'id' });

        if (error) throw error;
        count++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Literary text ${text.title}: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${count} literary texts`);
  }

  /**
   * Migrate student progress
   */
  async migrateStudentProgress() {
    console.log('📊 Migrating student progress...');
    
    if (!jsonData.progress?.length) {
      console.log('   No progress records to migrate');
      return;
    }

    for (const progress of jsonData.progress) {
      try {
        const studentId = this.generateUUIDFromNumber(progress.userId);
        
        const progressData = {
          student_id: studentId,
          lesson_id: progress.activity || 'general',
          lesson_type: 'general',
          status: 'completed',
          progress_percentage: 100,
          score: progress.score,
          max_score: 100,
          attempts: 1,
          started_at: progress.timestamp,
          completed_at: progress.timestamp,
          last_attempt: progress.timestamp
        };

        const { error } = await supabase
          .from('student_progress')
          .upsert(progressData, { 
            onConflict: 'student_id,lesson_id',
            ignoreDuplicates: false 
          });

        if (error) throw error;
        this.migrationStats.progress++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Progress record: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.progress} progress records`);
  }

  /**
   * Migrate course enrollments
   */
  async migrateCourseEnrollments() {
    console.log('🎯 Migrating course enrollments...');
    
    if (!jsonData.course_enrollments?.length) {
      console.log('   No course enrollments to migrate');
      return;
    }

    for (const enrollment of jsonData.course_enrollments) {
      try {
        const studentId = this.generateUUIDFromNumber(enrollment.user_id);
        const courseId = this.generateUUIDFromNumber(enrollment.course_id);
        
        const enrollmentData = {
          student_id: studentId,
          course_id: courseId,
          progress_percentage: enrollment.progress_percentage || 0,
          current_lesson: enrollment.current_lesson,
          completed_lessons: enrollment.completed_lessons || [],
          is_completed: enrollment.is_completed || false,
          completion_score: enrollment.completion_score,
          student_rating: enrollment.student_rating,
          student_review: enrollment.student_review,
          enrolled_at: enrollment.enrolled_at || new Date().toISOString(),
          last_accessed: enrollment.last_accessed || new Date().toISOString(),
          completed_at: enrollment.completed_at
        };

        const { error } = await supabase
          .from('course_enrollments')
          .upsert(enrollmentData, { onConflict: 'student_id,course_id' });

        if (error) throw error;
        this.migrationStats.enrollments++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Course enrollment: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.enrollments} course enrollments`);
  }

  /**
   * Migrate reading progress
   */
  async migrateReadingProgress() {
    console.log('📖 Migrating reading progress...');
    
    if (!jsonData.reading_progress?.length) {
      console.log('   No reading progress to migrate');
      return;
    }

    let count = 0;
    for (const progress of jsonData.reading_progress) {
      try {
        const studentId = this.generateUUIDFromString(progress.user_id);
        const textId = this.generateUUIDFromNumber(progress.text_id);
        
        const progressData = {
          student_id: studentId,
          text_id: textId,
          progress_percentage: progress.progress_percentage || 0,
          last_position: progress.last_position || 0,
          reading_time_minutes: progress.reading_time_minutes || 0,
          comprehension_score: progress.comprehension_score,
          completed: progress.completed || false,
          notes: progress.notes,
          started_at: progress.started_at || new Date().toISOString(),
          last_read_at: progress.last_read_at || new Date().toISOString(),
          completed_at: progress.completed_at
        };

        const { error } = await supabase
          .from('reading_progress')
          .upsert(progressData, { onConflict: 'student_id,text_id' });

        if (error) throw error;
        count++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Reading progress: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${count} reading progress records`);
  }

  /**
   * Migrate text reviews
   */
  async migrateTextReviews() {
    console.log('⭐ Migrating text reviews...');
    
    if (!jsonData.text_reviews?.length) {
      console.log('   No text reviews to migrate');
      return;
    }

    for (const review of jsonData.text_reviews) {
      try {
        const studentId = this.generateUUIDFromString(review.user_id);
        const textId = this.generateUUIDFromNumber(review.text_id);
        
        const reviewData = {
          text_id: textId,
          student_id: studentId,
          rating: review.rating,
          review: review.review,
          helpful_votes: review.helpful_votes || 0,
          created_at: review.created_at || new Date().toISOString()
        };

        const { error } = await supabase
          .from('text_reviews')
          .upsert(reviewData, { onConflict: 'student_id,text_id' });

        if (error) throw error;
        this.migrationStats.reviews++;
        
      } catch (error) {
        this.migrationStats.errors.push(`Text review: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.reviews} text reviews`);
  }

  /**
   * Migrate user avatars
   */
  async migrateUserAvatars() {
    console.log('🎭 Migrating user avatars...');
    
    const avatarSources = [];
    
    // Combine waifu_avatars and avatars arrays
    if (jsonData.waifu_avatars?.length) {
      avatarSources.push(...jsonData.waifu_avatars.map(a => ({ ...a, source: 'waifu' })));
    }
    if (jsonData.avatars?.length) {
      avatarSources.push(...jsonData.avatars.map(a => ({ ...a, source: 'avatar' })));
    }

    if (!avatarSources.length) {
      console.log('   No avatars to migrate');
      return;
    }

    for (const avatar of avatarSources) {
      try {
        const userId = this.generateUUIDFromString(avatar.userId);
        
        const avatarData = {
          user_id: userId,
          avatar_url: avatar.primaryUrl || avatar.avatarUrl || avatar.avatarImageUrl,
          thumbnail_url: avatar.primaryUrl || avatar.avatarUrl || avatar.avatarImageUrl,
          style: avatar.style || avatar.customizations?.style || 'classic',
          level: avatar.userLevel || avatar.level || 'A1',
          prompt: avatar.prompt,
          prediction_id: avatar.predictionId,
          provider: 'replicate',
          generation_cost: avatar.cost || 0.001,
          provider_data: avatar.replicateData || {},
          is_active: true,
          is_primary: false, // Will be set manually later
          created_at: avatar.generatedAt || avatar.createdAt || new Date().toISOString(),
          updated_at: avatar.updatedAt || new Date().toISOString()
        };

        const { error } = await supabase
          .from('user_avatars')
          .insert(avatarData);

        if (error && !error.message.includes('duplicate')) {
          throw error;
        }
        
        this.migrationStats.avatars++;
        
      } catch (error) {
        this.migrationStats.errors.push(`User avatar: ${error.message}`);
      }
    }

    console.log(`✅ Migrated ${this.migrationStats.avatars} user avatars`);
  }

  /**
   * Print migration summary
   */
  printMigrationSummary() {
    console.log('\n🎉 Migration completed!\n');
    
    console.log('📊 Migration Summary:');
    console.log(`   Users: ${this.migrationStats.users}`);
    console.log(`   Student Progress: ${this.migrationStats.progress}`);
    console.log(`   Courses: ${this.migrationStats.courses}`);
    console.log(`   Course Enrollments: ${this.migrationStats.enrollments}`);
    console.log(`   Literary Texts: ${this.migrationStats.texts}`);
    console.log(`   User Avatars: ${this.migrationStats.avatars}`);
    console.log(`   Categories: ${this.migrationStats.categories}`);
    console.log(`   Reviews: ${this.migrationStats.reviews}`);
    
    if (this.migrationStats.errors.length > 0) {
      console.log(`\n⚠️ Errors encountered (${this.migrationStats.errors.length}):`);
      this.migrationStats.errors.forEach(error => console.log(`   - ${error}`));
    } else {
      console.log('\n✅ No errors encountered!');
    }

    console.log('\n🔗 Next steps:');
    console.log('   1. Review the migrated data in your Supabase dashboard');
    console.log('   2. Update your backend routes to use Supabase');
    console.log('   3. Test the application with the new database');
    console.log('   4. Update any hardcoded IDs in your frontend code');
  }

  /**
   * Utility functions
   */
  createSlug(text) {
    return text
      .toLowerCase()
      .replace(/[àáâäã]/g, 'a')
      .replace(/[èéêë]/g, 'e')
      .replace(/[ìíîï]/g, 'i')
      .replace(/[òóôöõ]/g, 'o')
      .replace(/[ùúûü]/g, 'u')
      .replace(/[ñ]/g, 'n')
      .replace(/[ç]/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  generateUUIDFromNumber(num) {
    // Create deterministic UUID from number
    const hex = num.toString(16).padStart(8, '0');
    return `${hex.substring(0,8)}-0000-4000-8000-${hex.padStart(12, '0')}`;
  }

  generateUUIDFromString(str) {
    // Simple hash to UUID conversion
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    const hex = Math.abs(hash).toString(16).padStart(8, '0');
    return `${hex.substring(0,8)}-0000-4000-8000-${hex.padStart(12, '0')}`;
  }

  findCategoryIdByName(categoryName) {
    if (!categoryName) return null;
    
    const category = jsonData.course_categories?.find(cat => 
      cat.name.toLowerCase() === categoryName.toLowerCase()
    );
    return category?.id || null;
  }
}

/**
 * Main execution
 */
async function main() {
  const migration = new MigrationManager();
  await migration.runMigration();
}

// Run migration if script is executed directly
if (require.main === module) {
  main().catch(console.error);
}

module.exports = { MigrationManager };