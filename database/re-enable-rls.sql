-- ===========================================
-- RE-ENABLE ROW LEVEL SECURITY AFTER MIGRATION
-- ===========================================
-- This script re-enables RLS after successful data migration
-- Run this AFTER the migration script completes

BEGIN;

-- Re-enable RLS on all tables after migration
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;  
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.literature_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.literature_authors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.literary_texts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.literature_moderation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reading_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.text_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_avatars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

COMMIT;

SELECT 'RLS RE-ENABLED - DATABASE FULLY SECURED' as status;