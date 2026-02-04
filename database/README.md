# Database Migration Guide - JSON to PostgreSQL

This guide walks you through migrating from the current JSON-based database to PostgreSQL via Supabase.

## 📋 Prerequisites

1. **Supabase Project**: Create a project at [supabase.com](https://supabase.com)
2. **Environment Variables**: Configure your environment
3. **Node.js**: Ensure you have Node.js installed
4. **Backup**: Keep a backup of your current `db.json`

## 🔧 Step 1: Supabase Setup

### 1.1 Create Supabase Project
1. Go to [supabase.com](https://supabase.com) and create a new project
2. Choose a name: `lingua-kai-platform`
3. Set a secure database password
4. Wait for the project to be ready (2-3 minutes)

### 1.2 Get Your Credentials
From your Supabase dashboard, go to **Settings > API**:

- **Project URL**: `https://your-project.supabase.co`
- **Anon/Public Key**: `eyJhbGciOiJIUzI1NiIsIn...` (public, safe for frontend)
- **Service Role Key**: `eyJhbGciOiJIUzI1NiIsIn...` (secret, server-side only)

### 1.3 Update Environment Variables

Add to your root `.env` file:
```bash
# Keep existing Supabase credentials
REACT_APP_SUPABASE_URL="https://your-project.supabase.co"
REACT_APP_SUPABASE_ANON_KEY="your-anon-key"
```

Add to your `server/.env` file:
```bash
# Add these new variables
SUPABASE_SERVICE_ROLE_KEY="your-service-role-key"
```

## 🗄️ Step 2: Run Database Schema

### 2.1 Execute Schema in Supabase
1. Open your Supabase dashboard
2. Go to **SQL Editor**
3. Copy and paste the contents of `server/database/schema.sql`
4. Click **Run** to create all tables and indexes

### 2.2 Set Up RLS Policies
1. In the SQL Editor, create a new query
2. Copy and paste the contents of `server/database/rls-policies.sql`
3. Click **Run** to enable Row Level Security

## 🔄 Step 3: Run Data Migration

### 3.1 Install Migration Dependencies
```bash
cd server
npm install @supabase/supabase-js
```

### 3.2 Run Migration Script
```bash
# From the server directory
node database/migrate-from-json.js
```

The migration will:
- ✅ Test your Supabase connection
- ✅ Create a default admin user
- ✅ Migrate all data from `db.json`
- ✅ Show a detailed summary

### 3.3 Expected Output
```
🚀 Starting migration from JSON to PostgreSQL...

✅ Supabase connection successful
👤 Creating default admin user...
📚 Migrating course categories...
✅ Migrated 9 course categories
📖 Migrating literature categories...
✅ Migrated 4 literature categories
[...more migration steps...]

🎉 Migration completed!

📊 Migration Summary:
   Users: 1
   Student Progress: 1
   Courses: 4
   [... other counts ...]
```

## 🔧 Step 4: Update Backend Code

### 4.1 Replace JSON Database Calls
The new `DatabaseService` replaces all JSON operations. Update your routes:

**Before (JSON):**
```javascript
const getDbData = () => {
  const data = fs.readFileSync('db.json', 'utf8');
  return JSON.parse(data);
};
```

**After (Supabase):**
```javascript
const { databaseService } = require('./services/database');

const users = await databaseService.getAllUsers();
```

### 4.2 Update Route Files
Key files to update:
- `routes/user.js` - Use `getUserProfile`, `upsertUserProfile`
- `routes/courses.js` - Use `getCourses`, `upsertCourse`  
- `routes/text.js` - Use `getLiteraryTexts`, `saveReadingProgress`
- `routes/ai.js` - Use `saveStudentProgress`

## 🧪 Step 5: Test Migration

### 5.1 Verify Data in Supabase
1. Go to **Database > Tables** in Supabase dashboard
2. Check that all tables have data:
   - `user_profiles` should have your users
   - `courses` should have your courses
   - `student_progress` should have progress records
   - etc.

### 5.2 Test API Endpoints
```bash
# Test health endpoint
curl http://localhost:3001/api/health

# Test user endpoint (replace with actual user ID)
curl http://localhost:3001/api/user/profile/[user-id]
```

### 5.3 Test Frontend
1. Start your development server: `npm start`
2. Test key functionalities:
   - User login/registration
   - Course browsing
   - Progress tracking
   - Avatar system

## 📚 Step 6: Schema Understanding

### Core Tables Structure

```sql
-- User management
user_profiles        -- Extended profiles for auth.users
student_progress     -- Learning progress and scores

-- Course system  
courses             -- Course catalog
course_categories   -- Course organization
course_enrollments  -- Student-course relationships

-- Literature system
literary_texts      -- Reading materials
literature_authors  -- Author information
reading_progress    -- Reading tracking

-- Customization
user_avatars        -- AI-generated avatars

-- System
audit_logs         -- Security audit trail
system_settings    -- Configuration
```

### Key Features

1. **UUID Primary Keys**: Future-proof scalable identifiers
2. **Row Level Security**: Automatic data isolation
3. **Audit Logging**: Track all important changes
4. **Full Text Search**: Built-in PostgreSQL search
5. **Real-time Updates**: Supabase subscriptions
6. **JSON Columns**: Flexible data storage
7. **Triggers**: Automatic timestamp updates

## 🔒 Security Features

1. **RLS Policies**: Students can only see their data
2. **Role-based Access**: Teachers see institution data
3. **Admin Controls**: Full system access for admins
4. **Audit Trail**: All changes logged
5. **Input Validation**: Database constraints
6. **Encrypted Storage**: All data encrypted at rest

## 🚀 Production Deployment

### Environment Variables
```bash
# Production .env
REACT_APP_SUPABASE_URL="https://your-project.supabase.co"
REACT_APP_SUPABASE_ANON_KEY="your-production-anon-key"

# Production server/.env  
SUPABASE_SERVICE_ROLE_KEY="your-production-service-key"
```

### Database Backups
Supabase automatically backs up your database daily. For additional safety:
1. Enable Point-in-Time Recovery in Supabase dashboard
2. Set up custom backup schedules if needed

## 🔧 Troubleshooting

### Common Issues

**❌ "relation does not exist"**
- Run the schema SQL file first
- Check table names match exactly

**❌ "RLS policy violation"**  
- Run the RLS policies SQL file
- Check user has proper role assignments

**❌ "Connection refused"**
- Verify Supabase URL and keys
- Check network connectivity

**❌ "Migration fails"**
- Check db.json file exists and is valid
- Verify all environment variables are set
- Check Supabase service role key permissions

### Debug Mode
Enable detailed logging:
```bash
DEBUG=supabase* node database/migrate-from-json.js
```

## 📞 Support

If you encounter issues:
1. Check the Supabase dashboard logs
2. Review the migration error messages
3. Verify your environment variables
4. Check the troubleshooting section above

## 🎯 Next Steps After Migration

1. **Remove JSON Dependencies**: Delete `db.json` after successful migration
2. **Update Frontend**: Replace any hardcoded IDs
3. **Add Monitoring**: Set up error tracking with Sentry
4. **Performance Testing**: Test with larger datasets
5. **Backup Strategy**: Configure regular backups
6. **Documentation**: Update API documentation

---

**⚡ Pro Tip**: Keep your `db.json` file as backup until you've thoroughly tested the new database system in production!