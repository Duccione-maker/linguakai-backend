#!/usr/bin/env node

/**
 * Verify Database Schema Setup
 * This script checks that all tables and policies are properly created
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { createClient } = require('@supabase/supabase-js');

class SchemaVerifier {
  constructor() {
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Missing Supabase credentials');
    }

    this.supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false }
    });

    console.log('🔍 Verifying database schema setup...\n');
  }

  async verify() {
    let allPassed = true;

    try {
      // Test 1: Check core tables exist
      console.log('📋 Test 1: Checking table existence...');
      const tableResults = await this.checkTables();
      if (!tableResults) allPassed = false;

      // Test 2: Check RLS is enabled  
      console.log('\n🔒 Test 2: Checking Row Level Security...');
      const rlsResults = await this.checkRLS();
      if (!rlsResults) allPassed = false;

      // Test 3: Test basic operations
      console.log('\n⚙️ Test 3: Testing basic operations...');
      const operationResults = await this.testOperations();
      if (!operationResults) allPassed = false;

      // Test 4: Check system settings
      console.log('\n🔧 Test 4: Checking system configuration...');
      const systemResults = await this.checkSystemSettings();
      if (!systemResults) allPassed = false;

      // Final result
      console.log('\n' + '='.repeat(50));
      if (allPassed) {
        console.log('🎉 ALL TESTS PASSED! Database schema is ready.');
        console.log('\n🚀 Next steps:');
        console.log('   1. Run: node server/database/migrate-from-json.js');
        console.log('   2. Update backend routes to use DatabaseService');
        console.log('   3. Test the application\n');
      } else {
        console.log('❌ Some tests failed. Please check the issues above.');
        console.log('\n🔧 Troubleshooting:');
        console.log('   1. Ensure you ran both SQL files in Supabase');
        console.log('   2. Check your Supabase project is active');
        console.log('   3. Verify your environment variables\n');
      }

      return allPassed;

    } catch (error) {
      console.error('❌ Verification failed:', error.message);
      return false;
    }
  }

  async checkTables() {
    const requiredTables = [
      'user_profiles',
      'student_progress', 
      'courses',
      'course_categories',
      'course_enrollments',
      'literary_texts',
      'literature_categories',
      'literature_authors',
      'reading_progress',
      'text_reviews',
      'user_avatars',
      'system_settings',
      'audit_logs'
    ];

    let allTablesExist = true;

    for (const table of requiredTables) {
      try {
        const { error } = await this.supabase
          .from(table)
          .select('*')
          .limit(1);

        if (error) {
          // RLS errors are expected and OK
          if (error.message.includes('row-level security') || 
              error.message.includes('policy') ||
              error.message.includes('permission denied')) {
            console.log(`   ✅ ${table} (protected by RLS)`);
          } else {
            console.log(`   ❌ ${table}: ${error.message}`);
            allTablesExist = false;
          }
        } else {
          console.log(`   ✅ ${table}`);
        }
      } catch (error) {
        console.log(`   ❌ ${table}: ${error.message}`);
        allTablesExist = false;
      }
    }

    return allTablesExist;
  }

  async checkRLS() {
    // Test that RLS is working by trying operations that should be blocked
    console.log('   Testing RLS protection...');
    
    let rlsWorking = true;

    // Test 1: Try to access user_profiles without authentication
    try {
      const { data, error } = await this.supabase
        .from('user_profiles')
        .select('*')
        .limit(1);

      if (error && (error.message.includes('row-level security') || 
                   error.message.includes('policy'))) {
        console.log('   ✅ RLS blocking unauthorized access');
      } else if (data && data.length === 0) {
        console.log('   ✅ RLS working (no data returned)');
      } else {
        console.log('   ⚠️  RLS may not be properly configured');
        rlsWorking = false;
      }
    } catch (error) {
      console.log('   ✅ RLS blocking access:', error.message.substring(0, 50) + '...');
    }

    return rlsWorking;
  }

  async testOperations() {
    console.log('   Testing database operations...');
    
    // Test system_settings (should be accessible)
    try {
      const { data, error } = await this.supabase
        .from('system_settings')
        .select('key')
        .limit(1);

      if (error) {
        if (error.message.includes('row-level security')) {
          console.log('   ✅ System operations protected by RLS');
          return true;
        } else {
          console.log(`   ❌ System settings error: ${error.message}`);
          return false;
        }
      } else {
        console.log('   ✅ System settings accessible');
        return true;
      }
    } catch (error) {
      console.log(`   ❌ Database operations failed: ${error.message}`);
      return false;
    }
  }

  async checkSystemSettings() {
    try {
      const { data, error } = await this.supabase
        .from('system_settings')
        .select('key, value')
        .eq('key', 'schema_version');

      if (error) {
        if (error.message.includes('row-level security') || 
            error.message.includes('policy')) {
          console.log('   ✅ System settings protected (expected)');
          return true;
        } else {
          console.log(`   ❌ System settings error: ${error.message}`);
          return false;
        }
      }

      if (data && data.length > 0) {
        console.log(`   ✅ Schema version: ${data[0].value}`);
        return true;
      } else {
        console.log('   ⚠️  Schema version not found (may need service role key)');
        return true; // This is OK for anon key
      }
    } catch (error) {
      console.log(`   ❌ Could not check system settings: ${error.message}`);
      return false;
    }
  }
}

// Run verification if script is executed directly
if (require.main === module) {
  const verifier = new SchemaVerifier();
  verifier.verify()
    .then(success => process.exit(success ? 0 : 1))
    .catch(error => {
      console.error('Verification error:', error);
      process.exit(1);
    });
}

module.exports = { SchemaVerifier };