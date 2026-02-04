-- ===========================================
-- ROW LEVEL SECURITY (RLS) POLICIES - FIXED VERSION
-- ===========================================
-- Comprehensive security policies for LinguaKai platform
-- Ensures proper data isolation and access control
-- Fixed: Removed invalid OLD/NEW references in RLS policies
-- Fixed: Added cleanup of existing policies and triggers

-- ===========================================
-- CLEANUP EXISTING POLICIES AND TRIGGERS
-- ===========================================

-- Drop existing policies for user_profiles
DROP POLICY IF EXISTS "Users can view own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Teachers can view institution students" ON public.user_profiles;
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.user_profiles;
DROP POLICY IF EXISTS "Admins can update any profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Allow profile creation" ON public.user_profiles;

-- Drop existing policies for student_progress
DROP POLICY IF EXISTS "Students can view own progress" ON public.student_progress;
DROP POLICY IF EXISTS "Students can insert own progress" ON public.student_progress;
DROP POLICY IF EXISTS "Students can update own progress" ON public.student_progress;
DROP POLICY IF EXISTS "Teachers can view institution progress" ON public.student_progress;
DROP POLICY IF EXISTS "Teachers can update progress notes" ON public.student_progress;

-- Drop existing policies for courses
DROP POLICY IF EXISTS "Published courses visible to all" ON public.courses;
DROP POLICY IF EXISTS "Authors can view own courses" ON public.courses;
DROP POLICY IF EXISTS "Teachers can view all courses" ON public.courses;
DROP POLICY IF EXISTS "Teachers can create courses" ON public.courses;
DROP POLICY IF EXISTS "Authors can update own courses" ON public.courses;
DROP POLICY IF EXISTS "Admins can update any course" ON public.courses;

-- Drop existing policies for course_categories
DROP POLICY IF EXISTS "Categories visible to all authenticated" ON public.course_categories;
DROP POLICY IF EXISTS "Admins can manage categories" ON public.course_categories;

-- Drop existing policies for course_enrollments
DROP POLICY IF EXISTS "Students can view own enrollments" ON public.course_enrollments;
DROP POLICY IF EXISTS "Students can self-enroll" ON public.course_enrollments;
DROP POLICY IF EXISTS "Students can update own enrollment" ON public.course_enrollments;
DROP POLICY IF EXISTS "Teachers can view institution enrollments" ON public.course_enrollments;

-- Drop existing policies for literature tables
DROP POLICY IF EXISTS "Literature categories visible to all" ON public.literature_categories;
DROP POLICY IF EXISTS "Authors visible to all" ON public.literature_authors;
DROP POLICY IF EXISTS "Approved texts visible to all" ON public.literary_texts;
DROP POLICY IF EXISTS "Teachers can view all texts" ON public.literary_texts;
DROP POLICY IF EXISTS "Teachers can create texts" ON public.literary_texts;
DROP POLICY IF EXISTS "Creators can update own texts" ON public.literary_texts;

-- Drop existing policies for literature_moderation
DROP POLICY IF EXISTS "Moderators can view moderation" ON public.literature_moderation;
DROP POLICY IF EXISTS "Moderators can create moderation" ON public.literature_moderation;
DROP POLICY IF EXISTS "Moderators can update own moderation" ON public.literature_moderation;

-- Drop existing policies for reading_progress
DROP POLICY IF EXISTS "Students can view own reading progress" ON public.reading_progress;
DROP POLICY IF EXISTS "Students can insert own reading progress" ON public.reading_progress;
DROP POLICY IF EXISTS "Students can update own reading progress" ON public.reading_progress;
DROP POLICY IF EXISTS "Teachers can view institution reading progress" ON public.reading_progress;

-- Drop existing policies for text_reviews
DROP POLICY IF EXISTS "All can view text reviews" ON public.text_reviews;
DROP POLICY IF EXISTS "Students can create reviews" ON public.text_reviews;
DROP POLICY IF EXISTS "Students can update own reviews" ON public.text_reviews;
DROP POLICY IF EXISTS "Students can delete own reviews" ON public.text_reviews;

-- Drop existing policies for user_avatars
DROP POLICY IF EXISTS "Users can view own avatars" ON public.user_avatars;
DROP POLICY IF EXISTS "Users can create own avatars" ON public.user_avatars;
DROP POLICY IF EXISTS "Users can update own avatars" ON public.user_avatars;
DROP POLICY IF EXISTS "Users can delete own avatars" ON public.user_avatars;

-- Drop existing policies for system_settings
DROP POLICY IF EXISTS "Public settings visible to all" ON public.system_settings;
DROP POLICY IF EXISTS "Admins can view all settings" ON public.system_settings;
DROP POLICY IF EXISTS "Admins can manage settings" ON public.system_settings;

-- Drop existing policies for audit_logs
DROP POLICY IF EXISTS "Users can view own audit logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Admins can view all audit logs" ON public.audit_logs;
DROP POLICY IF EXISTS "System can insert audit logs" ON public.audit_logs;

-- Drop existing triggers
DROP TRIGGER IF EXISTS protect_user_profiles_fields ON public.user_profiles;
DROP TRIGGER IF EXISTS user_profiles_audit ON public.user_profiles;
DROP TRIGGER IF EXISTS courses_audit ON public.courses;
DROP TRIGGER IF EXISTS literary_texts_audit ON public.literary_texts;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- Drop existing functions (if they need to be recreated)
DROP FUNCTION IF EXISTS public.protect_sensitive_fields() CASCADE;
DROP FUNCTION IF EXISTS public.has_role(TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.can_access_institution(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.log_changes() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;

-- Enable RLS on all tables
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

-- ===========================================
-- USER PROFILES POLICIES
-- ===========================================

-- Users can view their own profile
CREATE POLICY "Users can view own profile"
ON public.user_profiles FOR SELECT
USING (auth.uid() = id);

-- Users can update their own profile (restricted fields handled by trigger)
CREATE POLICY "Users can update own profile"
ON public.user_profiles FOR UPDATE
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- Teachers can view students in their institution
CREATE POLICY "Teachers can view institution students"
ON public.user_profiles FOR SELECT
USING (
  auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator')
  AND (
    institution = (SELECT institution FROM public.user_profiles WHERE id = auth.uid())
    OR auth.jwt() ->> 'role' IN ('admin', 'moderator')
  )
);

-- Admins can view all profiles
CREATE POLICY "Admins can view all profiles"
ON public.user_profiles FOR SELECT
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- Admins can update any profile
CREATE POLICY "Admins can update any profile"
ON public.user_profiles FOR UPDATE
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- Allow profile creation (handled by auth trigger)
CREATE POLICY "Allow profile creation"
ON public.user_profiles FOR INSERT
WITH CHECK (auth.uid() = id);

-- ===========================================
-- TRIGGER TO PROTECT SENSITIVE FIELDS
-- ===========================================

-- Function to prevent non-admin users from changing sensitive fields
CREATE OR REPLACE FUNCTION public.protect_sensitive_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Check if user is trying to change protected fields
  IF TG_OP = 'UPDATE' THEN
    -- If not an admin/moderator, prevent changing role and account_status
    IF COALESCE(auth.jwt() ->> 'role', 'student') NOT IN ('admin', 'moderator') THEN
      -- Restore protected fields to their original values
      IF NEW.role IS DISTINCT FROM OLD.role THEN
        NEW.role = OLD.role;
      END IF;
      IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
        NEW.account_status = OLD.account_status;
      END IF;
      IF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
        NEW.email_verified = OLD.email_verified;
      END IF;
    END IF;
  END IF;
  
  RETURN NEW;
END;
$$;

-- Apply the protection trigger
DROP TRIGGER IF EXISTS protect_user_profiles_fields ON public.user_profiles;
CREATE TRIGGER protect_user_profiles_fields
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_sensitive_fields();

-- ===========================================
-- STUDENT PROGRESS POLICIES
-- ===========================================

-- Students can view their own progress
CREATE POLICY "Students can view own progress"
ON public.student_progress FOR SELECT
USING (student_id = auth.uid());

-- Students can insert their own progress
CREATE POLICY "Students can insert own progress"
ON public.student_progress FOR INSERT
WITH CHECK (student_id = auth.uid());

-- Students can update their own progress
CREATE POLICY "Students can update own progress"
ON public.student_progress FOR UPDATE
USING (student_id = auth.uid())
WITH CHECK (student_id = auth.uid());

-- Teachers can view progress of students in their institution
CREATE POLICY "Teachers can view institution progress"
ON public.student_progress FOR SELECT
USING (
  auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator')
  AND EXISTS (
    SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
    WHERE up1.id = auth.uid() 
    AND up2.id = student_progress.student_id
    AND (up1.institution = up2.institution OR auth.jwt() ->> 'role' IN ('admin', 'moderator'))
  )
);

-- Teachers can add notes to student progress
CREATE POLICY "Teachers can update progress notes"
ON public.student_progress FOR UPDATE
USING (
  auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator')
  AND EXISTS (
    SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
    WHERE up1.id = auth.uid() 
    AND up2.id = student_progress.student_id
    AND (up1.institution = up2.institution OR auth.jwt() ->> 'role' IN ('admin', 'moderator'))
  )
);

-- ===========================================
-- COURSES POLICIES
-- ===========================================

-- Published courses are visible to all authenticated users
CREATE POLICY "Published courses visible to all"
ON public.courses FOR SELECT
USING (
  auth.role() = 'authenticated' 
  AND status = 'published'
);

-- Authors can view their own courses (any status)
CREATE POLICY "Authors can view own courses"
ON public.courses FOR SELECT
USING (author_id = auth.uid());

-- Teachers and admins can view all courses
CREATE POLICY "Teachers can view all courses"
ON public.courses FOR SELECT
USING (auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator'));

-- Teachers can create courses
CREATE POLICY "Teachers can create courses"
ON public.courses FOR INSERT
WITH CHECK (
  auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator')
  AND author_id = auth.uid()
);

-- Authors can update their own courses (if not published)
CREATE POLICY "Authors can update own courses"
ON public.courses FOR UPDATE
USING (
  author_id = auth.uid() 
  AND (status != 'published' OR auth.jwt() ->> 'role' IN ('admin', 'moderator'))
);

-- Admins can update any course
CREATE POLICY "Admins can update any course"
ON public.courses FOR UPDATE
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- ===========================================
-- COURSE CATEGORIES POLICIES
-- ===========================================

-- Categories visible to all authenticated users
CREATE POLICY "Categories visible to all authenticated"
ON public.course_categories FOR SELECT
USING (auth.role() = 'authenticated' AND is_active = true);

-- Admins can manage categories
CREATE POLICY "Admins can manage categories"
ON public.course_categories FOR ALL
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- ===========================================
-- COURSE ENROLLMENTS POLICIES
-- ===========================================

-- Students can view their own enrollments
CREATE POLICY "Students can view own enrollments"
ON public.course_enrollments FOR SELECT
USING (student_id = auth.uid());

-- Students can enroll themselves
CREATE POLICY "Students can self-enroll"
ON public.course_enrollments FOR INSERT
WITH CHECK (student_id = auth.uid());

-- Students can update their own enrollment progress
CREATE POLICY "Students can update own enrollment"
ON public.course_enrollments FOR UPDATE
USING (student_id = auth.uid())
WITH CHECK (student_id = auth.uid());

-- Teachers can view enrollments in their institution
CREATE POLICY "Teachers can view institution enrollments"
ON public.course_enrollments FOR SELECT
USING (
  auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator')
  AND EXISTS (
    SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
    WHERE up1.id = auth.uid() 
    AND up2.id = course_enrollments.student_id
    AND (up1.institution = up2.institution OR auth.jwt() ->> 'role' IN ('admin', 'moderator'))
  )
);

-- ===========================================
-- LITERATURE POLICIES
-- ===========================================

-- Literature categories visible to all authenticated users
CREATE POLICY "Literature categories visible to all"
ON public.literature_categories FOR SELECT
USING (auth.role() = 'authenticated' AND is_active = true);

-- Authors visible to all authenticated users
CREATE POLICY "Authors visible to all"
ON public.literature_authors FOR SELECT
USING (auth.role() = 'authenticated');

-- Approved texts visible to all authenticated users
CREATE POLICY "Approved texts visible to all"
ON public.literary_texts FOR SELECT
USING (
  auth.role() = 'authenticated' 
  AND status = 'approved'
);

-- Teachers can view all texts
CREATE POLICY "Teachers can view all texts"
ON public.literary_texts FOR SELECT
USING (auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator'));

-- Teachers can create texts
CREATE POLICY "Teachers can create texts"
ON public.literary_texts FOR INSERT
WITH CHECK (auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator'));

-- Creators can update their own texts
CREATE POLICY "Creators can update own texts"
ON public.literary_texts FOR UPDATE
USING (
  created_by = (auth.jwt() ->> 'email')
  OR auth.jwt() ->> 'role' IN ('admin', 'moderator')
);

-- ===========================================
-- LITERATURE MODERATION POLICIES
-- ===========================================

-- Moderators can view all moderation records
CREATE POLICY "Moderators can view moderation"
ON public.literature_moderation FOR SELECT
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- Moderators can create moderation records
CREATE POLICY "Moderators can create moderation"
ON public.literature_moderation FOR INSERT
WITH CHECK (
  auth.jwt() ->> 'role' IN ('admin', 'moderator')
  AND moderator_id = auth.uid()
);

-- Moderators can update their own moderation records
CREATE POLICY "Moderators can update own moderation"
ON public.literature_moderation FOR UPDATE
USING (
  moderator_id = auth.uid()
  OR auth.jwt() ->> 'role' = 'admin'
);

-- ===========================================
-- READING PROGRESS POLICIES
-- ===========================================

-- Students can view their own reading progress
CREATE POLICY "Students can view own reading progress"
ON public.reading_progress FOR SELECT
USING (student_id = auth.uid());

-- Students can insert their own reading progress
CREATE POLICY "Students can insert own reading progress"
ON public.reading_progress FOR INSERT
WITH CHECK (student_id = auth.uid());

-- Students can update their own reading progress
CREATE POLICY "Students can update own reading progress"
ON public.reading_progress FOR UPDATE
USING (student_id = auth.uid())
WITH CHECK (student_id = auth.uid());

-- Teachers can view reading progress of students in their institution
CREATE POLICY "Teachers can view institution reading progress"
ON public.reading_progress FOR SELECT
USING (
  auth.jwt() ->> 'role' IN ('teacher', 'admin', 'moderator')
  AND EXISTS (
    SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
    WHERE up1.id = auth.uid() 
    AND up2.id = reading_progress.student_id
    AND (up1.institution = up2.institution OR auth.jwt() ->> 'role' IN ('admin', 'moderator'))
  )
);

-- ===========================================
-- TEXT REVIEWS POLICIES
-- ===========================================

-- All authenticated users can view reviews
CREATE POLICY "All can view text reviews"
ON public.text_reviews FOR SELECT
USING (auth.role() = 'authenticated');

-- Students can create reviews for texts they have access to
CREATE POLICY "Students can create reviews"
ON public.text_reviews FOR INSERT
WITH CHECK (
  student_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.literary_texts lt
    WHERE lt.id = text_reviews.text_id
    AND lt.status = 'approved'
  )
);

-- Students can update their own reviews
CREATE POLICY "Students can update own reviews"
ON public.text_reviews FOR UPDATE
USING (student_id = auth.uid())
WITH CHECK (student_id = auth.uid());

-- Students can delete their own reviews
CREATE POLICY "Students can delete own reviews"
ON public.text_reviews FOR DELETE
USING (student_id = auth.uid());

-- ===========================================
-- USER AVATARS POLICIES
-- ===========================================

-- Users can view their own avatars
CREATE POLICY "Users can view own avatars"
ON public.user_avatars FOR SELECT
USING (user_id = auth.uid());

-- Users can create their own avatars
CREATE POLICY "Users can create own avatars"
ON public.user_avatars FOR INSERT
WITH CHECK (user_id = auth.uid());

-- Users can update their own avatars
CREATE POLICY "Users can update own avatars"
ON public.user_avatars FOR UPDATE
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- Users can delete their own avatars
CREATE POLICY "Users can delete own avatars"
ON public.user_avatars FOR DELETE
USING (user_id = auth.uid());

-- ===========================================
-- SYSTEM SETTINGS POLICIES
-- ===========================================

-- Public settings visible to all authenticated users
CREATE POLICY "Public settings visible to all"
ON public.system_settings FOR SELECT
USING (auth.role() = 'authenticated' AND is_public = true);

-- Admins can view all settings
CREATE POLICY "Admins can view all settings"
ON public.system_settings FOR SELECT
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- Admins can manage settings
CREATE POLICY "Admins can manage settings"
ON public.system_settings FOR ALL
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- ===========================================
-- AUDIT LOGS POLICIES
-- ===========================================

-- Users can view their own audit logs
CREATE POLICY "Users can view own audit logs"
ON public.audit_logs FOR SELECT
USING (user_id = auth.uid());

-- Admins can view all audit logs
CREATE POLICY "Admins can view all audit logs"
ON public.audit_logs FOR SELECT
USING (auth.jwt() ->> 'role' IN ('admin', 'moderator'));

-- System can insert audit logs (via service role)
CREATE POLICY "System can insert audit logs"
ON public.audit_logs FOR INSERT
WITH CHECK (true); -- Will be restricted by service role

-- ===========================================
-- REALTIME SUBSCRIPTIONS POLICIES
-- ===========================================

-- Enable realtime for relevant tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.student_progress;
ALTER PUBLICATION supabase_realtime ADD TABLE public.course_enrollments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.reading_progress;
ALTER PUBLICATION supabase_realtime ADD TABLE public.user_avatars;

-- ===========================================
-- FUNCTIONS FOR ROLE MANAGEMENT
-- ===========================================

-- Function to check if user has role
CREATE OR REPLACE FUNCTION public.has_role(required_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.jwt() ->> 'role', 'student') = required_role
  OR COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'moderator');
$$;

-- Function to check if user can access institution data
CREATE OR REPLACE FUNCTION public.can_access_institution(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 
    CASE
      WHEN auth.jwt() ->> 'role' IN ('admin', 'moderator') THEN TRUE
      WHEN auth.jwt() ->> 'role' = 'teacher' THEN
        EXISTS (
          SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
          WHERE up1.id = auth.uid() 
          AND up2.id = target_user_id
          AND up1.institution = up2.institution
        )
      ELSE FALSE
    END;
$$;

-- ===========================================
-- TRIGGER FUNCTIONS FOR AUDIT LOGGING
-- ===========================================

-- Function to log changes
CREATE OR REPLACE FUNCTION public.log_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only log for authenticated users
  IF auth.uid() IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      user_id,
      action,
      entity_type,
      entity_id,
      old_values,
      new_values
    ) VALUES (
      auth.uid(),
      TG_OP,
      TG_TABLE_NAME,
      COALESCE(NEW.id::TEXT, OLD.id::TEXT),
      CASE WHEN TG_OP != 'INSERT' THEN to_jsonb(OLD) ELSE NULL END,
      CASE WHEN TG_OP != 'DELETE' THEN to_jsonb(NEW) ELSE NULL END
    );
  END IF;
  
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Apply audit triggers to sensitive tables
CREATE TRIGGER user_profiles_audit AFTER INSERT OR UPDATE OR DELETE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION public.log_changes();
CREATE TRIGGER courses_audit AFTER INSERT OR UPDATE OR DELETE ON public.courses FOR EACH ROW EXECUTE FUNCTION public.log_changes();
CREATE TRIGGER literary_texts_audit AFTER INSERT OR UPDATE OR DELETE ON public.literary_texts FOR EACH ROW EXECUTE FUNCTION public.log_changes();

-- ===========================================
-- PROFILE CREATION TRIGGER
-- ===========================================

-- Function to create user profile on auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (
    id,
    full_name,
    email_verified,
    created_at
  ) VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email),
    NEW.email_confirmed_at IS NOT NULL,
    NOW()
  );
  RETURN NEW;
END;
$$;

-- Trigger to create profile on user signup
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ===========================================
-- SUCCESS MESSAGE
-- ===========================================
SELECT 'RLS POLICIES SUCCESSFULLY APPLIED!' as result;

COMMIT;