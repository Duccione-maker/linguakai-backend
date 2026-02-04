-- ===========================================
-- INSTITUTION MANAGEMENT SCHEMA
-- ===========================================
-- Multi-tenant support for educational institutions
-- Each school/district gets isolated data

-- Institution types and settings
CREATE TABLE IF NOT EXISTS public.institutions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  
  -- Basic information
  name VARCHAR(200) NOT NULL,
  slug VARCHAR(100) NOT NULL UNIQUE,
  display_name VARCHAR(200),
  
  -- Institution type
  type VARCHAR(50) DEFAULT 'school' CHECK (type IN ('school', 'district', 'university', 'private', 'online')),
  
  -- Contact information
  email VARCHAR(255),
  phone VARCHAR(50),
  website VARCHAR(255),
  
  -- Address
  address_line1 VARCHAR(200),
  address_line2 VARCHAR(200),
  city VARCHAR(100),
  state VARCHAR(100),
  postal_code VARCHAR(20),
  country VARCHAR(100) DEFAULT 'Italy',
  
  -- Academic settings
  academic_year_start DATE,
  academic_year_end DATE,
  timezone VARCHAR(50) DEFAULT 'Europe/Rome',
  locale VARCHAR(10) DEFAULT 'it_IT',
  
  -- Subscription and limits
  subscription_tier VARCHAR(20) DEFAULT 'basic' CHECK (subscription_tier IN ('trial', 'basic', 'premium', 'enterprise')),
  max_students INTEGER DEFAULT 100,
  max_teachers INTEGER DEFAULT 10,
  max_classes INTEGER DEFAULT 20,
  
  -- Feature flags
  features JSONB DEFAULT '{
    "ai_tutoring": true,
    "speech_recognition": true,
    "progress_analytics": true,
    "parent_portal": false,
    "api_access": false,
    "white_label": false
  }',
  
  -- Branding customization
  branding JSONB DEFAULT '{
    "logo_url": null,
    "primary_color": "#3B82F6",
    "secondary_color": "#1E40AF",
    "custom_css": null
  }',
  
  -- Data retention and compliance
  data_retention_months INTEGER DEFAULT 36,
  compliance_settings JSONB DEFAULT '{
    "ferpa_enabled": true,
    "coppa_enabled": true,
    "gdpr_enabled": true
  }',
  
  -- Status and metadata
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial', 'archived')),
  trial_ends_at TIMESTAMP WITH TIME ZONE,
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- Admin contact
  primary_contact_id UUID, -- Will reference user_profiles after creation
  
  -- Billing information
  billing_email VARCHAR(255),
  billing_address JSONB DEFAULT '{}'
);

-- Add foreign key constraint for primary contact
-- ALTER TABLE public.institutions 
-- ADD CONSTRAINT fk_institutions_primary_contact 
-- FOREIGN KEY (primary_contact_id) REFERENCES public.user_profiles(id);

-- Institution classes/groups
CREATE TABLE IF NOT EXISTS public.institution_classes (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  institution_id UUID REFERENCES public.institutions(id) ON DELETE CASCADE,
  
  -- Class information
  name VARCHAR(100) NOT NULL,
  code VARCHAR(50), -- Class code like "5A", "Grade-3-B"
  description TEXT,
  
  -- Academic details
  grade_level VARCHAR(20),
  subject VARCHAR(50),
  academic_year VARCHAR(20),
  
  -- Schedule
  schedule JSONB DEFAULT '{}', -- Days, times, room numbers
  
  -- Teacher assignment
  primary_teacher_id UUID REFERENCES public.user_profiles(id),
  co_teachers UUID[], -- Array of teacher IDs
  
  -- Student limits
  max_students INTEGER DEFAULT 30,
  current_students INTEGER DEFAULT 0,
  
  -- Class settings
  settings JSONB DEFAULT '{
    "auto_enroll": false,
    "public_join": false,
    "parent_visibility": true
  }',
  
  -- Status
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'archived', 'draft')),
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- Ensure unique class codes within institution
  UNIQUE(institution_id, code)
);

-- Class enrollments (students in classes)
CREATE TABLE IF NOT EXISTS public.class_enrollments (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  class_id UUID REFERENCES public.institution_classes(id) ON DELETE CASCADE,
  student_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  
  -- Enrollment details
  enrolled_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  enrolled_by UUID REFERENCES public.user_profiles(id),
  
  -- Academic status
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'completed', 'withdrawn', 'transferred')),
  
  -- Performance tracking
  overall_grade VARCHAR(5), -- A+, A, B+, etc.
  attendance_percentage DECIMAL(5,2),
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- One enrollment per student per class
  UNIQUE(class_id, student_id)
);

-- Institution API keys (for LMS integrations)
CREATE TABLE IF NOT EXISTS public.institution_api_keys (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  institution_id UUID REFERENCES public.institutions(id) ON DELETE CASCADE,
  
  -- API key details
  name VARCHAR(100) NOT NULL,
  key_hash VARCHAR(255) NOT NULL, -- Hashed API key
  key_prefix VARCHAR(20) NOT NULL, -- First few characters for identification
  
  -- Permissions
  permissions JSONB DEFAULT '[
    "read:students",
    "read:progress",
    "write:enrollments"
  ]',
  
  -- Usage tracking
  last_used_at TIMESTAMP WITH TIME ZONE,
  usage_count INTEGER DEFAULT 0,
  
  -- Status
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  expires_at TIMESTAMP WITH TIME ZONE,
  
  -- Metadata
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- Ensure unique key prefix per institution
  UNIQUE(institution_id, key_prefix)
);

-- Institution settings and configurations
CREATE TABLE IF NOT EXISTS public.institution_settings (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  institution_id UUID REFERENCES public.institutions(id) ON DELETE CASCADE,
  
  -- Setting key-value pairs
  setting_key VARCHAR(100) NOT NULL,
  setting_value JSONB NOT NULL,
  
  -- Metadata
  description TEXT,
  is_system BOOLEAN DEFAULT FALSE, -- System vs user-configurable
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  -- One value per setting per institution
  UNIQUE(institution_id, setting_key)
);

-- ===========================================
-- UPDATE USER PROFILES FOR INSTITUTIONS
-- ===========================================

-- Add institution reference to user profiles if not exists
ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS institution_id UUID REFERENCES public.institutions(id);

-- Add class reference for students
ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS primary_class_id UUID REFERENCES public.institution_classes(id);

-- Add employee information for teachers/staff
ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS employee_id VARCHAR(50);

ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS department VARCHAR(100);

ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS hire_date DATE;

-- Add parent/guardian information for students
ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS parent_email VARCHAR(255);

ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS parent_phone VARCHAR(50);

ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS emergency_contact JSONB DEFAULT '{}';

-- ===========================================
-- INDEXES FOR PERFORMANCE
-- ===========================================

-- Institution indexes
CREATE INDEX IF NOT EXISTS idx_institutions_type ON public.institutions(type);
CREATE INDEX IF NOT EXISTS idx_institutions_status ON public.institutions(status);
CREATE INDEX IF NOT EXISTS idx_institutions_subscription ON public.institutions(subscription_tier);

-- Class indexes
CREATE INDEX IF NOT EXISTS idx_institution_classes_institution ON public.institution_classes(institution_id);
CREATE INDEX IF NOT EXISTS idx_institution_classes_teacher ON public.institution_classes(primary_teacher_id);
CREATE INDEX IF NOT EXISTS idx_institution_classes_status ON public.institution_classes(status);

-- Class enrollment indexes
CREATE INDEX IF NOT EXISTS idx_class_enrollments_class ON public.class_enrollments(class_id);
CREATE INDEX IF NOT EXISTS idx_class_enrollments_student ON public.class_enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_class_enrollments_status ON public.class_enrollments(status);

-- User profile institution indexes
CREATE INDEX IF NOT EXISTS idx_user_profiles_institution ON public.user_profiles(institution_id);
CREATE INDEX IF NOT EXISTS idx_user_profiles_class ON public.user_profiles(primary_class_id);

-- API key indexes
CREATE INDEX IF NOT EXISTS idx_api_keys_institution ON public.institution_api_keys(institution_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON public.institution_api_keys(key_hash);

-- Settings indexes
CREATE INDEX IF NOT EXISTS idx_institution_settings_key ON public.institution_settings(institution_id, setting_key);

-- ===========================================
-- TRIGGERS FOR AUTOMATIC UPDATES
-- ===========================================

-- Update institution updated_at timestamp
CREATE TRIGGER update_institutions_updated_at 
BEFORE UPDATE ON public.institutions 
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

CREATE TRIGGER update_institution_classes_updated_at 
BEFORE UPDATE ON public.institution_classes 
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

CREATE TRIGGER update_class_enrollments_updated_at 
BEFORE UPDATE ON public.class_enrollments 
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

CREATE TRIGGER update_institution_settings_updated_at 
BEFORE UPDATE ON public.institution_settings 
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

-- ===========================================
-- COMMENTS FOR DOCUMENTATION
-- ===========================================

COMMENT ON TABLE public.institutions IS 'Educational institutions (schools, districts, universities)';
COMMENT ON TABLE public.institution_classes IS 'Classes/groups within institutions';
COMMENT ON TABLE public.class_enrollments IS 'Student enrollment in specific classes';
COMMENT ON TABLE public.institution_api_keys IS 'API keys for LMS integrations and external access';
COMMENT ON TABLE public.institution_settings IS 'Custom settings per institution';

-- ===========================================
-- SAMPLE DATA FOR TESTING
-- ===========================================

-- Insert sample institution for testing
INSERT INTO public.institutions (
  name, 
  slug, 
  display_name, 
  type, 
  email, 
  city, 
  country,
  subscription_tier,
  status
) VALUES (
  'Istituto Comprensivo Demo',
  'istituto-demo',
  'IC Demo - Scuola Primaria e Secondaria',
  'school',
  'admin@istituto-demo.it',
  'Roma',
  'Italy',
  'premium',
  'active'
) ON CONFLICT (slug) DO NOTHING;

-- Success message
SELECT 'Institution management schema created successfully!' as result;