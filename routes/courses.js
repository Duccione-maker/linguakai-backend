const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const DatabaseService = require('../services/database');

// TODO: Importa le tue funzioni di autenticazione esistenti
// const { authenticateToken, isAdmin } = require('../middleware/auth');

// ================================
// CONFIGURAZIONE UPLOAD FILE
// ================================

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = path.join(__dirname, '../uploads/courses');
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    // Nome file: timestamp_userId_originalname
    const timestamp = Date.now();
    const userId = req.user?.id || 'anonymous';
    const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    cb(null, `${timestamp}_${userId}_${sanitizedName}`);
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accetta ZIP, H5P, SCORM
    const allowedExtensions = ['.zip', '.h5p', '.scorm'];
    const extension = path.extname(file.originalname).toLowerCase();
    
    if (allowedExtensions.includes(extension)) {
      cb(null, true);
    } else {
      cb(new Error('Formato file non supportato. Usa ZIP, H5P o SCORM.'), false);
    }
  }
});

// ================================
// ROUTES PUBBLICHE (STUDENTI)
// ================================

// GET /api/courses - Lista corsi pubblici con filtri
router.get('/', async (req, res) => {
  console.log('📚 GET /api/courses - Lista corsi dal DATABASE', new Date().toISOString());
  console.log('📥 Query parametri:', JSON.stringify(req.query, null, 2));
  
  try {
    const { 
      level, 
      category, 
      search, 
      page = 1, 
      limit = 12,
      sortBy = 'created_at',
      sortOrder = 'DESC'
    } = req.query;

    const offset = (page - 1) * limit;

    // 🔄 LEGGI DAL DATABASE REALE
    const db = req.app.locals.db.getData();
    let courses = db.courses || [];
    
    console.log('📊 Corsi totali nel database:', courses.length);

    // ✅ FILTRA SOLO CORSI APPROVATI
    courses = courses.filter(course => course.status === 'approved');
    console.log('📊 Corsi approvati:', courses.length);

    // 🔍 APPLICA FILTRI
    if (level) {
      courses = courses.filter(course => course.level === level);
      console.log(`📊 Dopo filtro livello ${level}:`, courses.length);
    }

    if (category) {
      courses = courses.filter(course => course.category === category);
      console.log(`📊 Dopo filtro categoria ${category}:`, courses.length);
    }

    if (search) {
      const searchLower = search.toLowerCase();
      courses = courses.filter(course => 
        course.title.toLowerCase().includes(searchLower) ||
        course.description.toLowerCase().includes(searchLower)
      );
      console.log(`📊 Dopo ricerca "${search}":`, courses.length);
    }

    // 📅 ORDINAMENTO
    courses.sort((a, b) => {
      const aValue = a[sortBy];
      const bValue = b[sortBy];
      
      if (sortOrder === 'DESC') {
        return new Date(bValue) - new Date(aValue);
      } else {
        return new Date(aValue) - new Date(bValue);
      }
    });

    // 📄 PAGINAZIONE
    const totalCourses = courses.length;
    const totalPages = Math.ceil(totalCourses / limit);
    const paginatedCourses = courses.slice(offset, offset + parseInt(limit));

    // 🔧 FORMATTA I CORSI PER IL FRONTEND
    const formattedCourses = paginatedCourses.map(course => ({
      id: course.id,
      title: course.title,
      description: course.description,
      level: course.level,
      author_name: course.author_name,
      duration_hours: course.duration_hours,
      average_rating: course.average_rating || 0,
      total_enrollments: course.total_enrollments || 0,
      published_at: course.published_at?.split('T')[0], // Solo la data
      categories: course.category // Singola categoria per ora
    }));

    const result = {
      success: true,
      courses: formattedCourses,
      pagination: {
        currentPage: parseInt(page),
        totalPages: totalPages,
        totalCourses: totalCourses,
        hasNext: parseInt(page) < totalPages,
        hasPrev: parseInt(page) > 1
      },
      filters: {
        level,
        category,
        search,
        sortBy,
        sortOrder
      },
      timestamp: new Date().toISOString()
    };

    console.log('✅ Corsi dal database restituiti:', formattedCourses.length);
    res.json(result);

  } catch (error) {
    console.error('❌ Errore lista corsi dal database:', error);
    
    res.status(500).json({
      success: false,
      error: 'Errore caricamento corsi dal database',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/courses/categories - Lista categorie dal database
router.get('/categories', async (req, res) => {
  console.log('🗂️ GET /api/courses/categories from PostgreSQL', new Date().toISOString());
  
  try {
    const categories = await DatabaseService.getCourseCategories();
    const courses = await DatabaseService.getCourses({ status: 'published' });
    
    // 📊 CALCOLA IL COUNT PER CATEGORIA
    const categoriesWithCount = categories
      .filter(cat => cat.is_active)
      .map(category => {
        const count = courses.filter(course => 
          course.category_id === category.id
        ).length;
        
        return {
          id: category.id,
          name: category.name,
          slug: category.slug,
          icon: category.icon,
          color: category.color,
          count: count
        };
      })
      .sort((a, b) => a.sort_order - b.sort_order);

    console.log('✅ Categories from PostgreSQL:', categoriesWithCount.length);

    res.json({
      success: true,
      categories: categoriesWithCount,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Error loading categories from PostgreSQL:', error);
    res.status(500).json({
      success: false,
      error: 'Errore caricamento categorie dal database',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/courses/:id - Dettaglio corso specifico dal database
router.get('/:id', async (req, res) => {
  console.log(`📖 GET /api/courses/${req.params.id} dal DATABASE`, new Date().toISOString());
  
  try {
    const courseId = parseInt(req.params.id);
    
    // 🔄 LEGGI DAL DATABASE REALE
    const db = req.app.locals.db.getData();
    const course = (db.courses || []).find(c => c.id === courseId);
    
    if (!course) {
      return res.status(404).json({
        success: false,
        error: 'Corso non trovato nel database',
        timestamp: new Date().toISOString()
      });
    }

    // 👥 VERIFICA ISCRIZIONE UTENTE (se autenticato)
    let userEnrollment = null;
    const userId = req.user?.id || 1; // MOCK user per ora
    
    const enrollment = (db.course_enrollments || []).find(e => 
      e.user_id === userId && e.course_id === courseId
    );
    
    if (enrollment) {
      userEnrollment = {
        enrolled: true,
        progress_percentage: enrollment.progress_percentage,
        last_accessed: enrollment.last_accessed,
        completed: enrollment.is_completed,
        rating: enrollment.student_rating
      };
    }

    console.log('✅ Corso trovato nel database:', course.title);

    res.json({
      success: true,
      course: course,
      userEnrollment: userEnrollment,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore dettaglio corso dal database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore caricamento corso dal database',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// ================================
// ROUTES AUTENTICATE (STUDENTI)
// ================================

// POST /api/courses/:id/enroll - Iscrizione a un corso
router.post('/:id/enroll', /* authenticateToken, */ async (req, res) => {
  console.log(`📝 POST /api/courses/${req.params.id}/enroll nel DATABASE`, new Date().toISOString());
  
  try {
    const courseId = parseInt(req.params.id);
    const userId = req.user?.id || 1; // MOCK user ID
    
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    
    // ✅ VERIFICA CHE IL CORSO ESISTA E SIA APPROVATO
    const course = (db.courses || []).find(c => c.id === courseId && c.status === 'approved');
    if (!course) {
      return res.status(404).json({
        success: false,
        error: 'Corso non trovato o non disponibile',
        timestamp: new Date().toISOString()
      });
    }
    
    // ✅ VERIFICA CHE L'UTENTE NON SIA GIÀ ISCRITTO
    const existingEnrollment = (db.course_enrollments || []).find(e => 
      e.user_id === userId && e.course_id === courseId
    );
    
    if (existingEnrollment) {
      return res.status(400).json({
        success: false,
        error: 'Utente già iscritto a questo corso',
        timestamp: new Date().toISOString()
      });
    }
    
    // 🆕 CREA NUOVA ISCRIZIONE
    const newEnrollment = {
      id: Date.now(),
      user_id: userId,
      course_id: courseId,
      progress_percentage: 0,
      current_lesson: null,
      completed_lessons: [],
      is_completed: false,
      completed_at: null,
      student_rating: null,
      student_review: null,
      enrolled_at: new Date().toISOString(),
      last_accessed: new Date().toISOString()
    };
    
    // 💾 SALVA NEL DATABASE
    if (!db.course_enrollments) {
      db.course_enrollments = [];
    }
    db.course_enrollments.push(newEnrollment);
    
    // 📈 AGGIORNA CONTATORE ISCRIZIONI CORSO
    course.total_enrollments = (course.total_enrollments || 0) + 1;
    
    // 💾 SALVA TUTTO
    const saved = req.app.locals.db.saveData(db);
    
    if (!saved) {
      throw new Error('Errore salvataggio database');
    }

    console.log('✅ Iscrizione creata nel database:', newEnrollment.id);

    res.json({
      success: true,
      message: 'Iscrizione completata con successo!',
      enrollment: newEnrollment,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore iscrizione nel database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore durante l\'iscrizione',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// PUT /api/courses/:id/progress - Aggiorna progresso corso
router.put('/:id/progress', /* authenticateToken, */ async (req, res) => {
  console.log(`📊 PUT /api/courses/${req.params.id}/progress nel DATABASE`, new Date().toISOString());
  
  try {
    const courseId = parseInt(req.params.id);
    const userId = req.user?.id || 1;
    const { progress_percentage, current_lesson, completed_lessons } = req.body;
    
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    
    // 🔍 TROVA ISCRIZIONE
    const enrollmentIndex = (db.course_enrollments || []).findIndex(e => 
      e.user_id === userId && e.course_id === courseId
    );
    
    if (enrollmentIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Iscrizione non trovata',
        timestamp: new Date().toISOString()
      });
    }
    
    // 📈 AGGIORNA PROGRESSO
    const enrollment = db.course_enrollments[enrollmentIndex];
    
    if (progress_percentage !== undefined) {
      enrollment.progress_percentage = Math.min(100, Math.max(0, progress_percentage));
    }
    
    if (current_lesson) {
      enrollment.current_lesson = current_lesson;
    }
    
    if (completed_lessons) {
      enrollment.completed_lessons = completed_lessons;
    }
    
    // ✅ SEGNA COME COMPLETATO SE 100%
    if (enrollment.progress_percentage >= 100 && !enrollment.is_completed) {
      enrollment.is_completed = true;
      enrollment.completed_at = new Date().toISOString();
    }
    
    enrollment.last_accessed = new Date().toISOString();
    
    // 💾 SALVA NEL DATABASE
    const saved = req.app.locals.db.saveData(db);
    
    if (!saved) {
      throw new Error('Errore salvataggio progresso');
    }

    console.log('📈 Progresso aggiornato nel database:', enrollment.progress_percentage + '%');

    res.json({
      success: true,
      message: 'Progresso aggiornato',
      progress: {
        percentage: enrollment.progress_percentage,
        current_lesson: enrollment.current_lesson,
        completed_lessons: enrollment.completed_lessons,
        is_completed: enrollment.is_completed
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore aggiornamento progresso nel database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore aggiornamento progresso',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/courses/:id/rate - Valuta un corso
router.post('/:id/rate', /* authenticateToken, */ async (req, res) => {
  console.log(`⭐ POST /api/courses/${req.params.id}/rate nel DATABASE`, new Date().toISOString());
  
  try {
    const courseId = parseInt(req.params.id);
    const userId = req.user?.id || 1;
    const { rating, review } = req.body;
    
    // Validazione rating
    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        error: 'Rating deve essere tra 1 e 5',
        timestamp: new Date().toISOString()
      });
    }
    
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    
    // 🔍 TROVA ISCRIZIONE
    const enrollmentIndex = (db.course_enrollments || []).findIndex(e => 
      e.user_id === userId && e.course_id === courseId
    );
    
    if (enrollmentIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Devi essere iscritto al corso per valutarlo',
        timestamp: new Date().toISOString()
      });
    }
    
    const enrollment = db.course_enrollments[enrollmentIndex];
    
    // 📝 SALVA RATING UTENTE
    const previousRating = enrollment.student_rating;
    enrollment.student_rating = rating;
    enrollment.student_review = review;
    
    // 🔍 TROVA E AGGIORNA CORSO
    const courseIndex = (db.courses || []).findIndex(c => c.id === courseId);
    if (courseIndex !== -1) {
      const course = db.courses[courseIndex];
      
      // 📊 RICALCOLA MEDIA RATING
      if (previousRating === null) {
        // Nuovo rating
        const totalRatings = course.total_ratings + 1;
        const currentSum = (course.average_rating || 0) * (course.total_ratings || 0);
        const newAverage = (currentSum + rating) / totalRatings;
        
        course.total_ratings = totalRatings;
        course.average_rating = Math.round(newAverage * 10) / 10; // Arrotonda a 1 decimale
      } else {
        // Aggiorna rating esistente
        const currentSum = (course.average_rating || 0) * (course.total_ratings || 0);
        const newSum = currentSum - previousRating + rating;
        course.average_rating = Math.round((newSum / course.total_ratings) * 10) / 10;
      }
    }
    
    // 💾 SALVA NEL DATABASE
    const saved = req.app.locals.db.saveData(db);
    
    if (!saved) {
      throw new Error('Errore salvataggio rating');
    }

    console.log('⭐ Rating salvato nel database:', rating, 'stelle');

    res.json({
      success: true,
      message: 'Valutazione salvata con successo!',
      rating: {
        user_id: userId,
        course_id: courseId,
        rating: rating,
        review: review,
        created_at: new Date().toISOString()
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore salvataggio rating nel database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore salvataggio valutazione',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// ================================
// ROUTES DOCENTI
// ================================

// POST /api/courses/upload - Upload nuovo corso
router.post('/upload', /* authenticateToken, */ upload.single('courseFile'), async (req, res) => {
  console.log('📤 POST /api/courses/upload nel DATABASE', new Date().toISOString());
  console.log('👤 Docente:', req.user?.id || 'guest');
  console.log('📁 File ricevuto:', req.file?.filename || 'nessuno');
  console.log('📝 Metadati:', JSON.stringify(req.body, null, 2));
  
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'File corso richiesto',
        timestamp: new Date().toISOString()
      });
    }

    const {
      title,
      description,
      level,
      category,
      duration_hours,
      learning_objectives,
      file_type = 'custom'
    } = req.body;

    // Validazione dati
    if (!title || !description || !level || !category) {
      return res.status(400).json({
        success: false,
        error: 'Titolo, descrizione, livello e categoria sono obbligatori',
        timestamp: new Date().toISOString()
      });
    }

    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    
    // 🆕 CREA NUOVO CORSO
    const newCourse = {
      id: Date.now(),
      title,
      description,
      level,
      category,
      author_id: req.user?.id || 1,
      author_name: req.user?.name || 'Docente Test',
      file_path: req.file.path,
      file_size: req.file.size,
      file_type,
      duration_hours: parseFloat(duration_hours) || 1,
      learning_objectives: learning_objectives || '',
      status: 'pending',
      admin_notes: '',
      reviewed_by: null,
      reviewed_at: null,
      total_enrollments: 0,
      average_rating: 0,
      total_ratings: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      published_at: null
    };

    // 💾 SALVA NEL DATABASE
    if (!db.courses) {
      db.courses = [];
    }
    
    db.courses.push(newCourse);
    
    const saved = req.app.locals.db.saveData(db);
    
    if (!saved) {
      throw new Error('Errore salvataggio corso nel database');
    }

    console.log('✅ Corso salvato nel database con ID:', newCourse.id);

    res.json({
      success: true,
      message: 'Corso caricato con successo! In attesa di approvazione.',
      course: {
        id: newCourse.id,
        title: newCourse.title,
        status: 'pending',
        file_size: req.file.size,
        file_name: req.file.filename
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore upload corso nel database:', error);
    
    // Rimuovi file se errore
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({
      success: false,
      error: 'Errore durante l\'upload del corso',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/courses/teacher/my-courses - Corsi del docente dal database
router.get('/teacher/my-courses', /* authenticateToken, */ async (req, res) => {
  console.log('👨‍🏫 GET /api/courses/teacher/my-courses dal DATABASE', new Date().toISOString());
  
  try {
    const teacherId = req.user?.id || 1; // MOCK per ora
    
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    const teacherCourses = (db.courses || []).filter(course => course.author_id === teacherId);

    console.log('✅ Corsi del docente trovati:', teacherCourses.length);

    res.json({
      success: true,
      courses: teacherCourses,
      teacher_id: teacherId,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore corsi docente dal database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore caricamento corsi docente',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// ================================
// ROUTES ADMIN
// ================================

// GET /api/courses/admin/pending - Corsi in attesa dal database
router.get('/admin/pending', /* authenticateToken, isAdmin, */ async (req, res) => {
  console.log('🔍 GET /api/courses/admin/pending dal DATABASE', new Date().toISOString());
  
  try {
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    const pendingCourses = (db.courses || []).filter(course => course.status === 'pending');

    console.log('✅ Corsi pending trovati:', pendingCourses.length);

    res.json({
      success: true,
      pendingCourses: pendingCourses,
      count: pendingCourses.length,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore corsi pending dal database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore caricamento corsi in attesa',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// PUT /api/courses/admin/:id/approve - Approva corso nel database
router.put('/admin/:id/approve', /* authenticateToken, isAdmin, */ async (req, res) => {
  console.log(`✅ PUT /api/courses/admin/${req.params.id}/approve nel DATABASE`, new Date().toISOString());
  
  try {
    const courseId = parseInt(req.params.id);
    const { admin_notes } = req.body;
    const adminId = req.user?.id || 1;
    
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    
    // 🔍 TROVA CORSO
    const courseIndex = (db.courses || []).findIndex(c => c.id === courseId);
    
    if (courseIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Corso non trovato',
        timestamp: new Date().toISOString()
      });
    }
    
    // ✅ AGGIORNA STATUS
    const course = db.courses[courseIndex];
    course.status = 'approved';
    course.admin_notes = admin_notes || '';
    course.reviewed_by = adminId;
    course.reviewed_at = new Date().toISOString();
    course.published_at = new Date().toISOString();
    course.updated_at = new Date().toISOString();
    
    // 💾 SALVA NEL DATABASE
    const saved = req.app.locals.db.saveData(db);
    
    if (!saved) {
      throw new Error('Errore salvataggio approvazione');
    }

    console.log(`✅ Corso ${courseId} approvato e salvato nel database`);

    res.json({
      success: true,
      message: 'Corso approvato con successo!',
      course_id: courseId,
      approved_by: adminId,
      admin_notes: admin_notes || '',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore approvazione corso nel database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore durante l\'approvazione',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// PUT /api/courses/admin/:id/reject - Rifiuta corso nel database
router.put('/admin/:id/reject', /* authenticateToken, isAdmin, */ async (req, res) => {
  console.log(`❌ PUT /api/courses/admin/${req.params.id}/reject nel DATABASE`, new Date().toISOString());
  
  try {
    const courseId = parseInt(req.params.id);
    const { admin_notes } = req.body;
    const adminId = req.user?.id || 1;
    
    if (!admin_notes || admin_notes.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Note di rifiuto obbligatorie',
        timestamp: new Date().toISOString()
      });
    }
    
    // 🔄 LEGGI DATABASE
    const db = req.app.locals.db.getData();
    
    // 🔍 TROVA CORSO
    const courseIndex = (db.courses || []).findIndex(c => c.id === courseId);
    
    if (courseIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Corso non trovato',
        timestamp: new Date().toISOString()
      });
    }
    
    // ❌ AGGIORNA STATUS
    const course = db.courses[courseIndex];
    course.status = 'rejected';
    course.admin_notes = admin_notes;
    course.reviewed_by = adminId;
    course.reviewed_at = new Date().toISOString();
    course.updated_at = new Date().toISOString();
    
    // 💾 SALVA NEL DATABASE
    const saved = req.app.locals.db.saveData(db);
    
    if (!saved) {
      throw new Error('Errore salvataggio rifiuto');
    }

    console.log(`❌ Corso ${courseId} rifiutato e salvato nel database`);

    res.json({
      success: true,
      message: 'Corso rifiutato',
      course_id: courseId,
      rejected_by: adminId,
      admin_notes: admin_notes,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore rifiuto corso nel database:', error);
    res.status(500).json({
      success: false,
      error: 'Errore durante il rifiuto',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// ================================
// GESTIONE ERRORI
// ================================

// Middleware gestione errori upload
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        error: 'File troppo grande. Limite: 500MB',
        timestamp: new Date().toISOString()
      });
    }
  }
  
  if (error.message.includes('Formato file non supportato')) {
    return res.status(400).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
  
  next(error);
});

module.exports = router;