/**
 * LINGUAKAI - Authentication Service (BACKEND)
 * Gestione completa autenticazione, ruoli e profili utente
 * Fix definitivo: ruolo sincronizzato tra Supabase Auth e profiles
 */

const { createClient } = require('@supabase/supabase-js');

class AuthService {
  constructor() {
    this.supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    this.supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
    this.supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    
    if (!this.supabaseUrl || !this.supabaseAnonKey || !this.supabaseServiceKey) {
      throw new Error('❌ Missing required Supabase configuration');
    }

    // Client user (with RLS)
    this.supabase = createClient(this.supabaseUrl, this.supabaseAnonKey);
    
    // Admin client (bypasses RLS)
    this.adminClient = createClient(this.supabaseUrl, this.supabaseServiceKey);
  }

  // ==========================================
  // 🔐 CORE AUTH METHODS
  // ==========================================

  /**
   * Sign up new user - CREA PROFILO IN profiles AUTOMATICAMENTE
   */
  async signUp({ email, password, role = 'student', fullName = null, metadata = {} }) {
    try {
      console.log(`🔐 [SIGNUP] Email: ${email}, Role: ${role}`);

      // Validate role
      const validRoles = ['student', 'teacher', 'admin'];
      if (!validRoles.includes(role)) {
        throw new Error(`❌ Invalid role: ${role}. Must be one of: ${validRoles.join(', ')}`);
      }

      // 1️⃣ CREATE USER IN AUTH.USERS
      const { data: authData, error: authError } = await this.adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true, // Auto-confirm email
        user_metadata: {
          role,
          full_name: fullName || email.split('@')[0],
          ...metadata
        }
      });

      if (authError) {
        console.error('❌ [SIGNUP] Supabase auth error:', authError);
        throw new Error(`Registration failed: ${authError.message}`);
      }

      console.log(`✅ [SIGNUP] Auth user created: ${authData.user.id}`);

      // 2️⃣ CREATE PROFILE IN profiles
      const profileData = {
        id: authData.user.id,
        full_name: fullName || email.split('@')[0],
        role,
        account_status: 'active',
        email_verified: true
      };

      const { data: profile, error: profileError } = await this.adminClient
        .from('profiles')
        .insert([profileData])
        .select()
        .single();

      if (profileError) {
        console.error('❌ [SIGNUP] Profile creation error:', profileError);
        // Profilo potrebbe già esistere (trigger), continua comunque
      }

      console.log(`✅ [SIGNUP] User created successfully: ${email}`);
      return {
        success: true,
        user: authData.user,
        profile: profile || profileData
      };

    } catch (error) {
      console.error('❌ [SIGNUP] Error:', error.message);
      throw error;
    }
  }

  /**
   * Sign in user - RITORNA PROFILO COMPLETO CON RUOLO
   */
  async signIn({ email, password }) {
    try {
      console.log(`🔐 [SIGNIN] Email: ${email}`);

      // 1️⃣ LOGIN IN AUTH
      const { data, error } = await this.supabase.auth.signInWithPassword({
        email,
        password
      });

      if (error) {
        console.error('❌ [SIGNIN] Auth error:', error);
        throw new Error(`Login failed: ${error.message}`);
      }

      // 2️⃣ GET PROFILE (with role!)
      const userProfile = await this.getUserProfile(data.user.id);

      if (!userProfile) {
        console.warn('⚠️ [SIGNIN] Profile not found, creating one');
        // Crea profilo se non esiste
        const newProfile = await this.createProfileIfMissing(data.user.id, data.user.user_metadata);
        return {
          success: true,
          user: data.user,
          session: data.session,
          profile: newProfile
        };
      }

      console.log(`✅ [SIGNIN] User logged in: ${email}, Role: ${userProfile.role}`);
      
      return {
        success: true,
        user: data.user,
        session: data.session,
        profile: userProfile
      };

    } catch (error) {
      console.error('❌ [SIGNIN] Error:', error.message);
      throw error;
    }
  }

  /**
   * Verify JWT token and return user + profile
   */
  async verifyToken(token) {
    try {
      console.log('🔐 [VERIFY TOKEN] Verifying...');

      // 1️⃣ VERIFY TOKEN WITH SUPABASE
      const { data: { user }, error } = await this.supabase.auth.getUser(token);
      
      if (error || !user) {
        console.error('❌ [VERIFY TOKEN] Invalid token:', error?.message);
        throw new Error('Invalid or expired token');
      }

      // 2️⃣ GET PROFILE
      const userProfile = await this.getUserProfile(user.id);

      if (!userProfile) {
        console.warn('⚠️ [VERIFY TOKEN] Profile not found');
        throw new Error('User profile not found');
      }

      console.log(`✅ [VERIFY TOKEN] Valid - User: ${user.email}, Role: ${userProfile.role}`);
      
      return {
        user,
        profile: userProfile
      };

    } catch (error) {
      console.error('❌ [VERIFY TOKEN] Error:', error.message);
      throw error;
    }
  }

  /**
   * Sign out user
   */
  async signOut(token) {
    try {
      console.log('🚪 [SIGNOUT] Logging out...');

      const { error } = await this.supabase.auth.signOut();
      if (error) throw error;

      console.log('✅ [SIGNOUT] Success');
      return { success: true };
    } catch (error) {
      console.error('❌ [SIGNOUT] Error:', error.message);
      throw error;
    }
  }

  // ==========================================
  // 👤 USER PROFILE METHODS
  // ==========================================

  /**
   * Get user profile from database
   */
  async getUserProfile(userId) {
    try {
      // Use adminClient to bypass RLS for backend verification
      const { data, error } = await this.adminClient
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (error && error.code !== 'PGRST116') { // Not found is OK
        console.error('❌ [GET PROFILE] Error:', error);
        throw error;
      }

      if (data) {
        console.log(`✅ [GET PROFILE] Found - User: ${userId}, Role: ${data.role}`);
      }

      return data;
    } catch (error) {
      console.error('❌ [GET PROFILE] Error:', error.message);
      return null;
    }
  }

  /**
   * Create profile if missing (fallback)
   */
  async createProfileIfMissing(userId, metadata = {}) {
    try {
      console.log(`📝 [CREATE PROFILE FALLBACK] User: ${userId}`);

      const profileData = {
        id: userId,
        full_name: metadata.full_name || 'User',
        role: metadata.role || 'student',
        account_status: 'active',
        email_verified: true
      };

      const { data, error } = await this.adminClient
        .from('profiles')
        .insert([profileData])
        .select()
        .single();

      if (error && error.code !== '23505') { // 23505 = unique violation (già esiste)
        console.error('❌ [CREATE PROFILE] Error:', error);
        return profileData;
      }

      console.log(`✅ [CREATE PROFILE] Created: ${userId}`);
      return data || profileData;

    } catch (error) {
      console.error('❌ [CREATE PROFILE] Error:', error.message);
      return null;
    }
  }

  /**
   * Update user profile
   */
  async updateUserProfile(userId, updates) {
    try {
      console.log(`📝 [UPDATE PROFILE] User: ${userId}`);

      const { data, error } = await this.adminClient
        .from('profiles')
        .update({
          ...updates,
          updated_at: new Date().toISOString()
        })
        .eq('id', userId)
        .select()
        .single();

      if (error) {
        console.error('❌ [UPDATE PROFILE] Error:', error);
        throw error;
      }

      console.log(`✅ [UPDATE PROFILE] Updated: ${userId}`);
      return data;
    } catch (error) {
      console.error('❌ [UPDATE PROFILE] Error:', error.message);
      throw error;
    }
  }

  // ==========================================
  // 🎯 ROLE CHECKING METHODS
  // ==========================================

  /**
   * Check if user has required role
   */
  hasRole(userProfile, requiredRole) {
    if (!userProfile || !userProfile.role) {
      console.warn('⚠️ [HAS ROLE] No profile or role found');
      return false;
    }

    const roleHierarchy = {
      'student': 1,
      'teacher': 2,
      'admin': 3
    };

    const userRoleLevel = roleHierarchy[userProfile.role] || 0;
    const requiredRoleLevel = roleHierarchy[requiredRole] || 0;

    const hasAccess = userRoleLevel >= requiredRoleLevel;
    
    console.log(`🎯 [HAS ROLE] User: ${userProfile.role} >= Required: ${requiredRole} = ${hasAccess}`);
    
    return hasAccess;
  }

  /**
   * Check if user is admin or teacher
   */
  isPrivilegedUser(userProfile) {
    if (!userProfile) return false;
    const isPrivileged = ['teacher', 'admin'].includes(userProfile.role);
    console.log(`🎯 [IS PRIVILEGED] User: ${userProfile.role} = ${isPrivileged}`);
    return isPrivileged;
  }

  /**
   * Check if user is admin
   */
  isAdmin(userProfile) {
    if (!userProfile) return false;
    const isAdmin = userProfile.role === 'admin';
    console.log(`🎯 [IS ADMIN] User: ${userProfile.role} = ${isAdmin}`);
    return isAdmin;
  }

  // ==========================================
  // 📋 ADMIN METHODS
  // ==========================================

  /**
   * List users by role
   */
  async listUsersByRole(role, limit = 50) {
    try {
      console.log(`📋 [LIST USERS] Role: ${role}`);

      const { data, error } = await this.adminClient
        .from('profiles')
        .select('*')
        .eq('role', role)
        .limit(limit);

      if (error) {
        console.error('❌ [LIST USERS] Error:', error);
        throw error;
      }

      console.log(`✅ [LIST USERS] Found ${data?.length || 0} users`);
      return data || [];
    } catch (error) {
      console.error('❌ [LIST USERS] Error:', error.message);
      throw error;
    }
  }

  /**
   * Change user role (admin only)
   */
  async changeUserRole(userId, newRole, adminProfile) {
    try {
      if (!this.isAdmin(adminProfile)) {
        throw new Error('❌ Only admins can change roles');
      }

      console.log(`🔄 [CHANGE ROLE] User: ${userId}, New Role: ${newRole}`);

      const { data, error } = await this.adminClient
        .from('profiles')
        .update({ role: newRole, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select()
        .single();

      if (error) {
        console.error('❌ [CHANGE ROLE] Error:', error);
        throw error;
      }

      console.log(`✅ [CHANGE ROLE] Changed: ${userId} → ${newRole}`);
      return data;
    } catch (error) {
      console.error('❌ [CHANGE ROLE] Error:', error.message);
      throw error;
    }
  }
}

// Export singleton
module.exports = new AuthService();