-- ===========================================
-- MULTI-TENANT ROW LEVEL SECURITY POLICIES - FINAL FIX
-- ===========================================
-- Enhanced RLS policies for institution-based multi-tenancy
-- Fixed to handle missing institution_id column in courses table

-- First, ensure all NEW tables have RLS enabled
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_settings ENABLE ROW LEVEL SECURITY;

-- ===========================================
-- INSTITUTION MANAGEMENT POLICIES
-- ===========================================

-- Users can view institutions they belong to
CREATE POLICY "Users can view own institution"
ON public.institutions FOR SELECT
USING (
  id = (
    SELECT institution_id 
    FROM public.user_profiles 
    WHERE id = auth.uid()
  )
  OR 
  COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
);

-- Only super admins can create new institutions
CREATE POLICY "Super admins can create institutions"
ON public.institutions FOR INSERT
WITH CHECK (COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin');

-- Institution admins and super admins can update their institution
CREATE POLICY "Admins can update own institution"
ON public.institutions FOR UPDATE
USING (
  (
    id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    AND COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  )
  OR 
  COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
);

-- Only super admins can delete institutions
CREATE POLICY "Super admins can delete institutions"
ON public.institutions FOR DELETE
USING (COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin');

-- ===========================================
-- ENHANCED USER PROFILES POLICIES
-- ===========================================

-- Drop existing user profile policies to recreate with institution support
DROP POLICY IF EXISTS "Users can view own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Teachers can view institution students" ON public.user_profiles;
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.user_profiles;
DROP POLICY IF EXISTS "Admins can update any profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Allow profile creation" ON public.user_profiles;

-- Users can view their own profile
CREATE POLICY "Users can view own profile"
ON public.user_profiles FOR SELECT
USING (auth.uid() = id);

-- Teachers and admins can view profiles within their institution
CREATE POLICY "Institution staff can view institution profiles"
ON public.user_profiles FOR SELECT
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('teacher', 'admin')
  AND institution_id = (
    SELECT institution_id 
    FROM public.user_profiles 
    WHERE id = auth.uid()
  )
  AND institution_id IS NOT NULL
);

-- Super admins can view all profiles
CREATE POLICY "Super admins can view all profiles"
ON public.user_profiles FOR SELECT
USING (COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin');

-- Users can update their own profile (with field restrictions via trigger)
CREATE POLICY "Users can update own profile"
ON public.user_profiles FOR UPDATE
USING (auth.uid() = id);

-- Institution admins can update profiles within their institution
CREATE POLICY "Institution admins can update institution profiles"
ON public.user_profiles FOR UPDATE
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- Allow profile creation (handled by auth trigger)
CREATE POLICY "Allow profile creation"
ON public.user_profiles FOR INSERT
WITH CHECK (auth.uid() = id);

-- ===========================================
-- CLASS MANAGEMENT POLICIES
-- ===========================================

-- Institution members can view classes in their institution
CREATE POLICY "Institution members can view institution classes"
ON public.institution_classes FOR SELECT
USING (
  institution_id = (
    SELECT institution_id 
    FROM public.user_profiles 
    WHERE id = auth.uid()
  )
  OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
);

-- Teachers and admins can create classes in their institution
CREATE POLICY "Institution staff can create classes"
ON public.institution_classes FOR INSERT
WITH CHECK (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('teacher', 'admin')
  AND institution_id = (
    SELECT institution_id 
    FROM public.user_profiles 
    WHERE id = auth.uid()
  )
  OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
);

-- Teachers can update classes they teach, admins can update all institution classes
CREATE POLICY "Staff can update institution classes"
ON public.institution_classes FOR UPDATE
USING (
  (
    primary_teacher_id = auth.uid()
    OR auth.uid() = ANY(co_teachers)
    OR (
      COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
      AND (
        institution_id = (
          SELECT institution_id 
          FROM public.user_profiles 
          WHERE id = auth.uid()
        )
        OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
      )
    )
  )
);

-- Admins can delete classes in their institution
CREATE POLICY "Institution admins can delete classes"
ON public.institution_classes FOR DELETE
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- ===========================================
-- CLASS ENROLLMENT POLICIES
-- ===========================================

-- Students can view their own enrollments
CREATE POLICY "Students can view own enrollments"
ON public.class_enrollments FOR SELECT
USING (student_id = auth.uid());

-- Teachers can view enrollments for their classes
CREATE POLICY "Teachers can view class enrollments"
ON public.class_enrollments FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.institution_classes ic
    WHERE ic.id = class_enrollments.class_id
    AND (
      ic.primary_teacher_id = auth.uid()
      OR auth.uid() = ANY(ic.co_teachers)
    )
  )
);

-- Institution staff can view all enrollments in their institution
CREATE POLICY "Institution staff can view institution enrollments"
ON public.class_enrollments FOR SELECT
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    EXISTS (
      SELECT 1 FROM public.institution_classes ic
      WHERE ic.id = class_enrollments.class_id
      AND (
        ic.institution_id = (
          SELECT institution_id 
          FROM public.user_profiles 
          WHERE id = auth.uid()
        )
        OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
      )
    )
  )
);

-- Teachers and admins can create enrollments for their institution's classes
CREATE POLICY "Institution staff can create enrollments"
ON public.class_enrollments FOR INSERT
WITH CHECK (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('teacher', 'admin', 'super_admin')
  AND EXISTS (
    SELECT 1 FROM public.institution_classes ic
    WHERE ic.id = class_enrollments.class_id
    AND (
      ic.institution_id = (
        SELECT institution_id 
        FROM public.user_profiles 
        WHERE id = auth.uid()
      )
      OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
    )
  )
);

-- Teachers and admins can update enrollments for their classes
CREATE POLICY "Staff can update class enrollments"
ON public.class_enrollments FOR UPDATE
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('teacher', 'admin', 'super_admin')
  AND EXISTS (
    SELECT 1 FROM public.institution_classes ic
    WHERE ic.id = class_enrollments.class_id
    AND (
      ic.primary_teacher_id = auth.uid()
      OR auth.uid() = ANY(ic.co_teachers)
      OR (
        COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
        AND (
          ic.institution_id = (
            SELECT institution_id 
            FROM public.user_profiles 
            WHERE id = auth.uid()
          )
          OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
        )
      )
    )
  )
);

-- ===========================================
-- API KEYS POLICIES
-- ===========================================

-- Institution admins can view their institution's API keys
CREATE POLICY "Institution admins can view API keys"
ON public.institution_api_keys FOR SELECT
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- Institution admins can create API keys for their institution
CREATE POLICY "Institution admins can create API keys"
ON public.institution_api_keys FOR INSERT
WITH CHECK (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- Institution admins can update their API keys
CREATE POLICY "Institution admins can update API keys"
ON public.institution_api_keys FOR UPDATE
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- Institution admins can delete their API keys
CREATE POLICY "Institution admins can delete API keys"
ON public.institution_api_keys FOR DELETE
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- ===========================================
-- INSTITUTION SETTINGS POLICIES
-- ===========================================

-- Institution members can view non-sensitive settings
CREATE POLICY "Institution members can view settings"
ON public.institution_settings FOR SELECT
USING (
  institution_id = (
    SELECT institution_id 
    FROM public.user_profiles 
    WHERE id = auth.uid()
  )
  OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
);

-- Institution admins can manage settings
CREATE POLICY "Institution admins can manage settings"
ON public.institution_settings FOR ALL
USING (
  COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin')
  AND (
    institution_id = (
      SELECT institution_id 
      FROM public.user_profiles 
      WHERE id = auth.uid()
    )
    OR COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin'
  )
);

-- ===========================================
-- ADD INSTITUTION_ID TO COURSES TABLE
-- ===========================================
-- Add the missing institution_id column to courses table

ALTER TABLE public.courses 
ADD COLUMN IF NOT EXISTS institution_id UUID REFERENCES public.institutions(id);

-- Add index for performance
CREATE INDEX IF NOT EXISTS idx_courses_institution ON public.courses(institution_id);

-- ===========================================
-- POLICIES FOR EXISTING TABLES (CONDITIONAL)
-- ===========================================

-- Check if student_progress table exists and create policies
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'student_progress') THEN
    -- Drop existing policies first
    DROP POLICY IF EXISTS "Students can view own progress" ON public.student_progress;
    DROP POLICY IF EXISTS "Students can insert own progress" ON public.student_progress;
    DROP POLICY IF EXISTS "Students can update own progress" ON public.student_progress;
    DROP POLICY IF EXISTS "Teachers can view institution progress" ON public.student_progress;
    DROP POLICY IF EXISTS "Teachers can update progress notes" ON public.student_progress;
    DROP POLICY IF EXISTS "Institution staff can view institution progress" ON public.student_progress;
    DROP POLICY IF EXISTS "Institution staff can update progress notes" ON public.student_progress;

    -- Students can view their own progress
    EXECUTE 'CREATE POLICY "Students can view own progress"
    ON public.student_progress FOR SELECT
    USING (student_id = auth.uid())';

    -- Students can insert their own progress
    EXECUTE 'CREATE POLICY "Students can insert own progress"
    ON public.student_progress FOR INSERT
    WITH CHECK (student_id = auth.uid())';

    -- Students can update their own progress
    EXECUTE 'CREATE POLICY "Students can update own progress"
    ON public.student_progress FOR UPDATE
    USING (student_id = auth.uid())';

    -- Institution staff can view progress of students in their institution
    EXECUTE 'CREATE POLICY "Institution staff can view institution progress"
    ON public.student_progress FOR SELECT
    USING (
      COALESCE(auth.jwt() ->> ''role'', ''student'') IN (''teacher'', ''admin'', ''super_admin'')
      AND (
        EXISTS (
          SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
          WHERE up1.id = auth.uid() 
          AND up2.id = student_progress.student_id
          AND up1.institution_id = up2.institution_id
          AND up1.institution_id IS NOT NULL
        )
        OR COALESCE(auth.jwt() ->> ''role'', ''student'') = ''super_admin''
      )
    )';

    -- Institution staff can update progress notes for their students
    EXECUTE 'CREATE POLICY "Institution staff can update progress notes"
    ON public.student_progress FOR UPDATE
    USING (
      COALESCE(auth.jwt() ->> ''role'', ''student'') IN (''teacher'', ''admin'', ''super_admin'')
      AND (
        EXISTS (
          SELECT 1 FROM public.user_profiles up1, public.user_profiles up2
          WHERE up1.id = auth.uid() 
          AND up2.id = student_progress.student_id
          AND up1.institution_id = up2.institution_id
          AND up1.institution_id IS NOT NULL
        )
        OR COALESCE(auth.jwt() ->> ''role'', ''student'') = ''super_admin''
      )
    )';

    RAISE NOTICE 'Student progress policies created successfully';
  ELSE
    RAISE NOTICE 'student_progress table does not exist, skipping policies';
  END IF;
END$$;

-- Check if courses table exists and create policies
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'courses') THEN
    -- Drop existing policies first
    DROP POLICY IF EXISTS "Published courses visible to all" ON public.courses;
    DROP POLICY IF EXISTS "Authors can view own courses" ON public.courses;
    DROP POLICY IF EXISTS "Teachers can view all courses" ON public.courses;
    DROP POLICY IF EXISTS "Teachers can create courses" ON public.courses;
    DROP POLICY IF EXISTS "Institution members can view available courses" ON public.courses;
    DROP POLICY IF EXISTS "Institution teachers can create courses" ON public.courses;

    -- Now create the fixed course policies with proper institution_id column
    EXECUTE 'CREATE POLICY "Institution members can view available courses"
    ON public.courses FOR SELECT
    USING (
      (
        status = ''published''
        AND (
          visibility = ''public''
          OR (
            visibility = ''institution''
            AND institution_id = (
              SELECT institution_id 
              FROM public.user_profiles 
              WHERE id = auth.uid()
            )
          )
        )
      )
      OR author_id = auth.uid()
      OR COALESCE(auth.jwt() ->> ''role'', ''student'') = ''super_admin''
    )';

    -- Institution teachers can create courses for their institution
    EXECUTE 'CREATE POLICY "Institution teachers can create courses"
    ON public.courses FOR INSERT
    WITH CHECK (
      COALESCE(auth.jwt() ->> ''role'', ''student'') IN (''teacher'', ''admin'', ''super_admin'')
      AND (
        institution_id = (
          SELECT institution_id 
          FROM public.user_profiles 
          WHERE id = auth.uid()
        )
        OR COALESCE(auth.jwt() ->> ''role'', ''student'') = ''super_admin''
        OR institution_id IS NULL  -- Allow public courses
      )
    )';

    RAISE NOTICE 'Courses policies created successfully with institution_id column';
  ELSE
    RAISE NOTICE 'courses table does not exist, skipping policies';
  END IF;
END$$;

-- ===========================================
-- HELPER FUNCTIONS FOR MULTI-TENANCY
-- ===========================================

-- Function to check if user can access institution
CREATE OR REPLACE FUNCTION public.user_can_access_institution(target_institution_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 
    CASE
      -- Super admins can access everything
      WHEN COALESCE(auth.jwt() ->> 'role', 'student') = 'super_admin' THEN TRUE
      -- Users can access their own institution
      WHEN EXISTS (
        SELECT 1 FROM public.user_profiles 
        WHERE id = auth.uid() 
        AND institution_id = target_institution_id
      ) THEN TRUE
      ELSE FALSE
    END;
$$;

-- Function to get user's institution ID
CREATE OR REPLACE FUNCTION public.get_user_institution_id()
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT institution_id 
  FROM public.user_profiles 
  WHERE id = auth.uid();
$$;

-- Function to check if user is institution admin
CREATE OR REPLACE FUNCTION public.user_is_institution_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.jwt() ->> 'role', 'student') IN ('admin', 'super_admin');
$$;

-- ===========================================
-- SUCCESS MESSAGE
-- ===========================================

SELECT 'Multi-tenant RLS policies (FINAL FIX) created successfully!' as result;