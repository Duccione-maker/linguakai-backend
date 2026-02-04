-- ===========================================
-- LINGUA KAI PLATFORM - CLEANUP AND SETUP
-- ===========================================
-- This script safely drops existing tables and recreates the complete schema
-- Execute this in Supabase SQL Editor to start fresh
-- Created: 2025-01-07

-- ===========================================
-- PHASE 1: CLEANUP - Drop existing tables
-- ===========================================

-- Drop tables in correct order (respecting foreign key dependencies)
-- System tables first
DROP TABLE IF EXISTS public.audit_logs CASCADE;
DROP TABLE IF EXISTS public.system_settings CASCADE;

-- Avatar tables
DROP TABLE IF EXISTS public.user_avatars CASCADE;

-- Literature system
DROP TABLE IF EXISTS public.text_reviews CASCADE;
DROP TABLE IF EXISTS public.reading_progress CASCADE;
DROP TABLE IF EXISTS public.literature_moderation CASCADE;
DROP TABLE IF EXISTS public.literary_texts CASCADE;
DROP TABLE IF EXISTS public.literature_authors CASCADE;
DROP TABLE IF EXISTS public.literature_categories CASCADE;

-- Course system
DROP TABLE IF EXISTS public.course_enrollments CASCADE;
DROP TABLE IF EXISTS public.courses CASCADE;
DROP TABLE IF EXISTS public.course_categories CASCADE;

-- User and progress tables
DROP TABLE IF EXISTS public.student_progress CASCADE;
DROP TABLE IF EXISTS public.user_profiles CASCADE;

-- Drop any remaining functions and triggers
DROP FUNCTION IF EXISTS public.update_updated_at_column() CASCADE;

-- Drop any custom indexes that might remain
DROP INDEX IF EXISTS idx_user_profiles_role;
DROP INDEX IF EXISTS idx_user_profiles_level;
DROP INDEX IF EXISTS idx_user_profiles_institution;
DROP INDEX IF EXISTS idx_student_progress_student_id;
DROP INDEX IF EXISTS idx_student_progress_lesson_type;
DROP INDEX IF EXISTS idx_student_progress_status;
DROP INDEX IF EXISTS idx_student_progress_last_attempt;
DROP INDEX IF EXISTS idx_courses_level;
DROP INDEX IF EXISTS idx_courses_category;
DROP INDEX IF EXISTS idx_courses_status;
DROP INDEX IF EXISTS idx_courses_author;
DROP INDEX IF EXISTS idx_courses_created_at;
DROP INDEX IF EXISTS idx_course_enrollments_student;
DROP INDEX IF EXISTS idx_course_enrollments_course;
DROP INDEX IF EXISTS idx_course_enrollments_completed;
DROP INDEX IF EXISTS idx_literary_texts_level;
DROP INDEX IF EXISTS idx_literary_texts_category;
DROP INDEX IF EXISTS idx_literary_texts_author;
DROP INDEX IF EXISTS idx_literary_texts_status;
DROP INDEX IF EXISTS idx_reading_progress_student;
DROP INDEX IF EXISTS idx_reading_progress_text;
DROP INDEX IF EXISTS idx_reading_progress_completed;
DROP INDEX IF EXISTS idx_user_avatars_user;
DROP INDEX IF EXISTS idx_user_avatars_active;
DROP INDEX IF EXISTS idx_user_avatars_unique_primary;
DROP INDEX IF EXISTS idx_audit_logs_user;
DROP INDEX IF EXISTS idx_audit_logs_action;
DROP INDEX IF EXISTS idx_audit_logs_created_at;

-- ===========================================
-- PHASE 2: SETUP - Enable Extensions
-- ===========================================

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ===========================================
-- PHASE 3: CREATE TABLES
-- ===========================================

-- User profiles (extends Supabase auth.users)
CREATE TABLE public.user_profiles (
  id UUID REFERENCES auth.users(id) PRIMARY KEY,
  username VARCHAR(50) UNIQUE,
  full_name VARCHAR(100),
  display_name VARCHAR(100),
  
  -- Learning profile
  current_level VARCHAR(10) DEFAULT 'A1' CHECK (current_level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  target_level VARCHAR(10) CHECK (target_level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  native_language VARCHAR(10) DEFAULT 'en',
  learning_languages TEXT[] DEFAULT ARRAY['it'],
  
  -- NAI (Nuovi Arrivati Italia) specific
  is_nai BOOLEAN DEFAULT FALSE,
  arrival_date DATE,
  mother_language VARCHAR(10),
  
  -- Academic info
  institution VARCHAR(200),
  class_code VARCHAR(50),
  student_id VARCHAR(100),
  
  -- User preferences
  avatar_style VARCHAR(20) DEFAULT 'classic',
  ui_language VARCHAR(10) DEFAULT 'it',
  pronunciation_accent VARCHAR(20) DEFAULT 'standard',
  
  -- Belt system (karate-themed gamification)
  belt_level INTEGER DEFAULT 1 CHECK (belt_level >= 1 AND belt_level <= 10),
  belt_color VARCHAR(20) DEFAULT 'white',
  total_points INTEGER DEFAULT 0,
  
  -- Activity tracking
  last_login_at TIMESTAMP WITH TIME ZONE,
  total_study_time_minutes INTEGER DEFAULT 0,
  streak_days INTEGER DEFAULT 0,
  last_activity_date DATE DEFAULT CURRENT_DATE,
  
  -- User status
  role VARCHAR(20) DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin', 'moderator')),
  account_status VARCHAR(20) DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'pending', 'archived')),
  email_verified BOOLEAN DEFAULT FALSE,
  
  -- Metadata
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- Privacy settings
  privacy_level VARCHAR(20) DEFAULT 'standard' CHECK (privacy_level IN ('minimal', 'standard', 'full')),
  share_progress BOOLEAN DEFAULT TRUE,
  
  -- Accessibility
  accessibility_settings JSONB DEFAULT '{}',
  
  -- Profile completion
  profile_completion_percentage INTEGER DEFAULT 0 CHECK (profile_completion_percentage >= 0 AND profile_completion_percentage <= 100)
);

-- Student progress tracking
CREATE TABLE public.student_progress (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  student_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  
  -- Activity identification
  lesson_id VARCHAR(100) NOT NULL,
  lesson_type VARCHAR(50) DEFAULT 'general' CHECK (lesson_type IN ('grammar', 'vocabulary', 'reading', 'listening', 'writing', 'speaking', 'cultural', 'general')),
  
  -- Progress metrics
  status VARCHAR(20) DEFAULT 'started' CHECK (status IN ('not_started', 'started', 'in_progress', 'completed', 'mastered', 'needs_review')),
  progress_percentage INTEGER DEFAULT 0 CHECK (progress_percentage >= 0 AND progress_percentage <= 100),
  
  -- Performance metrics
  score DECIMAL(5,2),
  max_score DECIMAL(5,2) DEFAULT 100,
  attempts INTEGER DEFAULT 1,
  time_spent_minutes INTEGER DEFAULT 0,
  
  -- Detailed results
  correct_answers INTEGER DEFAULT 0,
  total_questions INTEGER DEFAULT 0,
  accuracy_percentage DECIMAL(5,2) GENERATED ALWAYS AS (
    CASE WHEN total_questions > 0 THEN (correct_answers::DECIMAL / total_questions * 100) ELSE 0 END
  ) STORED,
  
  -- Learning data
  difficulty_level INTEGER DEFAULT 1 CHECK (difficulty_level >= 1 AND difficulty_level <= 5),
  mistakes JSONB DEFAULT '[]',
  strong_areas TEXT[],
  weak_areas TEXT[],
  
  -- Timestamps
  started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE,
  last_attempt TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- Feedback
  student_feedback TEXT,
  ai_feedback TEXT,
  teacher_notes TEXT,
  
  -- Metadata
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- Unique constraint for student + lesson
  UNIQUE(student_id, lesson_id)
);

-- Course categories
CREATE TABLE public.course_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  icon VARCHAR(50),
  color VARCHAR(7), -- Hex color code
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Courses
CREATE TABLE public.courses (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(200) NOT NULL UNIQUE,
  description TEXT,
  
  -- Course metadata
  level VARCHAR(10) NOT NULL CHECK (level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  category_id INTEGER REFERENCES public.course_categories(id),
  language VARCHAR(10) DEFAULT 'it',
  
  -- Course content
  learning_objectives TEXT[],
  prerequisites TEXT[],
  duration_hours DECIMAL(4,1),
  estimated_completion_time_hours DECIMAL(4,1),
  
  -- File information
  file_path VARCHAR(500),
  file_size BIGINT,
  file_type VARCHAR(20) CHECK (file_type IN ('scorm', 'h5p', 'video', 'pdf', 'interactive')),
  
  -- Authoring
  author_id UUID REFERENCES public.user_profiles(id),
  author_name VARCHAR(100),
  
  -- Publishing workflow
  status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'archived', 'published')),
  visibility VARCHAR(20) DEFAULT 'public' CHECK (visibility IN ('public', 'private', 'institution', 'class')),
  
  -- Review process
  reviewed_by UUID REFERENCES public.user_profiles(id),
  reviewed_at TIMESTAMP WITH TIME ZONE,
  admin_notes TEXT,
  moderation_notes TEXT,
  quality_score DECIMAL(3,1) CHECK (quality_score >= 0 AND quality_score <= 5),
  
  -- Engagement metrics
  total_enrollments INTEGER DEFAULT 0,
  active_enrollments INTEGER DEFAULT 0,
  completion_rate DECIMAL(5,2) DEFAULT 0,
  average_rating DECIMAL(3,1) DEFAULT 0 CHECK (average_rating >= 0 AND average_rating <= 5),
  total_ratings INTEGER DEFAULT 0,
  
  -- Content settings
  allow_download BOOLEAN DEFAULT FALSE,
  requires_completion BOOLEAN DEFAULT FALSE,
  certificate_enabled BOOLEAN DEFAULT FALSE,
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  published_at TIMESTAMP WITH TIME ZONE,
  archived_at TIMESTAMP WITH TIME ZONE
);

-- Course enrollments
CREATE TABLE public.course_enrollments (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  student_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE,
  
  -- Progress tracking
  progress_percentage INTEGER DEFAULT 0 CHECK (progress_percentage >= 0 AND progress_percentage <= 100),
  current_lesson VARCHAR(100),
  completed_lessons JSONB DEFAULT '[]',
  bookmarked_lessons JSONB DEFAULT '[]',
  
  -- Completion status
  is_completed BOOLEAN DEFAULT FALSE,
  completion_score DECIMAL(5,2),
  
  -- Student feedback
  student_rating INTEGER CHECK (student_rating >= 1 AND student_rating <= 5),
  student_review TEXT,
  
  -- Time tracking
  total_time_spent_minutes INTEGER DEFAULT 0,
  last_accessed TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  enrolled_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE,
  
  -- Certificate
  certificate_issued BOOLEAN DEFAULT FALSE,
  certificate_url VARCHAR(500),
  
  -- Unique enrollment per student per course
  UNIQUE(student_id, course_id)
);

-- Literature categories
CREATE TABLE public.literature_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  color VARCHAR(7), -- Hex color
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Authors
CREATE TABLE public.literature_authors (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  birth_year INTEGER,
  death_year INTEGER,
  nationality VARCHAR(50),
  biography TEXT,
  major_works TEXT[],
  literary_movement VARCHAR(100),
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Literary texts
CREATE TABLE public.literary_texts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(200) NOT NULL UNIQUE,
  author_id INTEGER REFERENCES public.literature_authors(id),
  
  -- Text metadata
  year_published INTEGER,
  period VARCHAR(50),
  genre VARCHAR(50) CHECK (genre IN ('prosa', 'poesia', 'teatro', 'saggio')),
  level VARCHAR(10) NOT NULL CHECK (level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  difficulty_level INTEGER DEFAULT 1 CHECK (difficulty_level >= 1 AND difficulty_level <= 5),
  
  -- Content
  description TEXT,
  full_text TEXT NOT NULL,
  excerpt TEXT,
  literary_analysis TEXT,
  
  -- Educational metadata
  main_themes TEXT[],
  keywords TEXT[],
  target_audience TEXT,
  estimated_reading_time INTEGER, -- minutes
  word_count INTEGER,
  
  -- Cultural context
  language VARCHAR(10) DEFAULT 'it',
  region VARCHAR(50),
  cultural_context TEXT,
  
  -- Educational resources
  discussion_questions JSONB DEFAULT '[]',
  vocabulary_focus JSONB DEFAULT '[]',
  exercises JSONB DEFAULT '[]',
  multimedia_resources JSONB DEFAULT '[]',
  
  -- Relationships
  category_id INTEGER REFERENCES public.literature_categories(id),
  related_texts UUID[],
  tags TEXT[],
  
  -- Difficulty indicators
  difficulty_indicators JSONB DEFAULT '{"vocabulary": "intermedio", "syntax": "semplice", "concepts": "complessi"}',
  
  -- Accessibility
  accessibility JSONB DEFAULT '{"dyslexia_friendly": true, "large_print_available": false, "audio_version": false}',
  
  -- Publishing
  status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'archived')),
  created_by VARCHAR(100),
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Literature moderation
CREATE TABLE public.literature_moderation (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  text_id UUID REFERENCES public.literary_texts(id) ON DELETE CASCADE,
  moderator_id UUID REFERENCES public.user_profiles(id),
  
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'needs_revision')),
  notes TEXT,
  
  -- Quality metrics
  quality_score DECIMAL(3,1) CHECK (quality_score >= 0 AND quality_score <= 5),
  educational_value INTEGER CHECK (educational_value >= 1 AND educational_value <= 5),
  language_appropriateness INTEGER CHECK (language_appropriateness >= 1 AND language_appropriateness <= 5),
  cultural_sensitivity INTEGER CHECK (cultural_sensitivity >= 1 AND cultural_sensitivity <= 5),
  
  reviewed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Reading progress
CREATE TABLE public.reading_progress (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  student_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  text_id UUID REFERENCES public.literary_texts(id) ON DELETE CASCADE,
  
  -- Progress tracking
  progress_percentage INTEGER DEFAULT 0 CHECK (progress_percentage >= 0 AND progress_percentage <= 100),
  last_position INTEGER DEFAULT 0,
  bookmarks JSONB DEFAULT '[]',
  
  -- Reading metrics
  reading_time_minutes INTEGER DEFAULT 0,
  comprehension_score DECIMAL(4,1),
  completed BOOLEAN DEFAULT FALSE,
  
  -- Student notes
  notes TEXT,
  highlights JSONB DEFAULT '[]',
  
  -- Timestamps
  started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_read_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE,
  
  -- Unique constraint
  UNIQUE(student_id, text_id)
);

-- Text reviews
CREATE TABLE public.text_reviews (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  text_id UUID REFERENCES public.literary_texts(id) ON DELETE CASCADE,
  student_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  review TEXT,
  helpful_votes INTEGER DEFAULT 0,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- One review per student per text
  UNIQUE(student_id, text_id)
);

-- Avatar customizations
CREATE TABLE public.user_avatars (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  
  -- Avatar data
  avatar_url VARCHAR(500),
  thumbnail_url VARCHAR(500),
  
  -- Generation data
  style VARCHAR(50) DEFAULT 'classic' CHECK (style IN ('classic', 'manga', 'realistic', 'cartoon')),
  level VARCHAR(10),
  prompt TEXT,
  
  -- External service data
  prediction_id VARCHAR(100),
  provider VARCHAR(50) DEFAULT 'replicate',
  generation_cost DECIMAL(8,6) DEFAULT 0,
  provider_data JSONB DEFAULT '{}',
  
  -- Status
  is_active BOOLEAN DEFAULT TRUE,
  is_primary BOOLEAN DEFAULT FALSE,
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- System settings
CREATE TABLE public.system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL,
  description TEXT,
  is_public BOOLEAN DEFAULT FALSE,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Audit log for important actions
CREATE TABLE public.audit_logs (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.user_profiles(id),
  
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(50),
  entity_id VARCHAR(100),
  
  old_values JSONB,
  new_values JSONB,
  
  ip_address INET,
  user_agent TEXT,
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ===========================================
-- PHASE 4: CREATE INDEXES
-- ===========================================

-- User profiles
CREATE INDEX idx_user_profiles_role ON public.user_profiles(role);
CREATE INDEX idx_user_profiles_level ON public.user_profiles(current_level);
CREATE INDEX idx_user_profiles_institution ON public.user_profiles(institution);

-- Student progress
CREATE INDEX idx_student_progress_student_id ON public.student_progress(student_id);
CREATE INDEX idx_student_progress_lesson_type ON public.student_progress(lesson_type);
CREATE INDEX idx_student_progress_status ON public.student_progress(status);
CREATE INDEX idx_student_progress_last_attempt ON public.student_progress(last_attempt);

-- Courses
CREATE INDEX idx_courses_level ON public.courses(level);
CREATE INDEX idx_courses_category ON public.courses(category_id);
CREATE INDEX idx_courses_status ON public.courses(status);
CREATE INDEX idx_courses_author ON public.courses(author_id);
CREATE INDEX idx_courses_created_at ON public.courses(created_at);

-- Course enrollments
CREATE INDEX idx_course_enrollments_student ON public.course_enrollments(student_id);
CREATE INDEX idx_course_enrollments_course ON public.course_enrollments(course_id);
CREATE INDEX idx_course_enrollments_completed ON public.course_enrollments(is_completed);

-- Literary texts
CREATE INDEX idx_literary_texts_level ON public.literary_texts(level);
CREATE INDEX idx_literary_texts_category ON public.literary_texts(category_id);
CREATE INDEX idx_literary_texts_author ON public.literary_texts(author_id);
CREATE INDEX idx_literary_texts_status ON public.literary_texts(status);

-- Reading progress
CREATE INDEX idx_reading_progress_student ON public.reading_progress(student_id);
CREATE INDEX idx_reading_progress_text ON public.reading_progress(text_id);
CREATE INDEX idx_reading_progress_completed ON public.reading_progress(completed);

-- Avatars
CREATE INDEX idx_user_avatars_user ON public.user_avatars(user_id);
CREATE INDEX idx_user_avatars_active ON public.user_avatars(is_active);

-- Partial unique index to ensure only one primary avatar per user
CREATE UNIQUE INDEX idx_user_avatars_unique_primary 
ON public.user_avatars(user_id) 
WHERE is_primary = true;

-- Audit logs
CREATE INDEX idx_audit_logs_user ON public.audit_logs(user_id);
CREATE INDEX idx_audit_logs_action ON public.audit_logs(action);
CREATE INDEX idx_audit_logs_created_at ON public.audit_logs(created_at);

-- ===========================================
-- PHASE 5: CREATE TRIGGERS
-- ===========================================

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply update triggers to relevant tables
CREATE TRIGGER update_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_student_progress_updated_at BEFORE UPDATE ON public.student_progress FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_courses_updated_at BEFORE UPDATE ON public.courses FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_course_categories_updated_at BEFORE UPDATE ON public.course_categories FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_literary_texts_updated_at BEFORE UPDATE ON public.literary_texts FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_literature_authors_updated_at BEFORE UPDATE ON public.literature_authors FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_user_avatars_updated_at BEFORE UPDATE ON public.user_avatars FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
CREATE TRIGGER update_system_settings_updated_at BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

-- ===========================================
-- PHASE 6: ADD DOCUMENTATION
-- ===========================================

COMMENT ON TABLE public.user_profiles IS 'Extended user profiles for language learning platform';
COMMENT ON TABLE public.student_progress IS 'Tracks learning progress and performance metrics';
COMMENT ON TABLE public.courses IS 'Course catalog with SCORM/H5P content support';
COMMENT ON TABLE public.course_enrollments IS 'Student enrollments and progress in courses';
COMMENT ON TABLE public.literary_texts IS 'Literary texts for reading comprehension';
COMMENT ON TABLE public.reading_progress IS 'Reading progress tracking for literature';
COMMENT ON TABLE public.user_avatars IS 'AI-generated user avatars and customizations';
COMMENT ON TABLE public.audit_logs IS 'System audit trail for security and compliance';

-- ===========================================
-- PHASE 7: INITIALIZE SYSTEM SETTINGS
-- ===========================================

-- Schema version tracking
INSERT INTO public.system_settings (key, value, description, is_public) 
VALUES ('schema_version', '"1.0.0"', 'Database schema version', false);

INSERT INTO public.system_settings (key, value, description, is_public) 
VALUES ('migration_completed_at', to_jsonb(NOW()::text), 'Timestamp of last completed migration', false);

-- Success message
SELECT 'SUCCESS: Database schema cleanup and setup completed!' as result;