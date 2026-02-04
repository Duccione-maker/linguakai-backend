-- ===========================================
-- TEMPORARY RLS BYPASS FOR DATA MIGRATION
-- ===========================================
-- This script temporarily disables RLS to allow data migration
-- Run this BEFORE the migration script, then re-enable RLS after

-- ⚠️  SECURITY WARNING: This temporarily removes security protections!
-- Only run this during migration in a development environment

BEGIN;

-- Temporarily disable RLS on all tables for migration
ALTER TABLE public.user_profiles DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_progress DISABLE ROW LEVEL SECURITY;  
ALTER TABLE public.courses DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_categories DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.literature_categories DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.literature_authors DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.literary_texts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.literature_moderation DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.reading_progress DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.text_reviews DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_avatars DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs DISABLE ROW LEVEL SECURITY;

COMMIT;

SELECT 'RLS TEMPORARILY DISABLED FOR MIGRATION' as status;