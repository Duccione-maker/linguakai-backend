// server/routes/letteratura.js
const express = require('express');
const router = express.Router();
const DatabaseService = require('../services/database');

// 📖 GET /api/letteratura/testi - Ottieni tutti i testi letterari
router.get('/testi', async (req, res) => {
  try {
    const { level, genre, category, status = 'approved' } = req.query;
    
    // Build filter object for DatabaseService
    const filters = { status };
    
    if (level) filters.level = level;
    if (genre) filters.genre = genre;
    if (category) filters.category_id = parseInt(category);
    
    const testi = await DatabaseService.getLiteraryTexts(filters);
    
    // Aggiungi statistiche e rimuovi testo completo per performance
    const testiConStats = testi.map(testo => ({
      ...testo,
      // Rimuovi testo completo per lista (performance)
      full_text: undefined,
      preview: testo.excerpt || (testo.full_text ? testo.full_text.substring(0, 200) + '...' : 'Nessun preview disponibile')
    }));
    
    console.log('✅ Literary texts from PostgreSQL:', testiConStats.length);
    
    res.json({
      success: true,
      testi: testiConStats,
      total: testiConStats.length,
      filters: { level, genre, category, status }
    });
    
  } catch (error) {
    console.error('❌ Error fetching literary texts from PostgreSQL:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero dei testi letterari',
      details: error.message
    });
  }
});

// 📖 GET /api/letteratura/testi/:id - Ottieni testo specifico
router.get('/testi/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = await readDatabase();
    
    const testo = db.testi_letterari?.find(t => t.id === parseInt(id));
    
    if (!testo) {
      return res.status(404).json({
        success: false,
        error: 'Testo non trovato'
      });
    }
    
    // Aggiungi informazioni correlate
    const author = db.authors?.find(a => a.name === testo.author);
    const relatedTexts = db.testi_letterari?.filter(t => 
      testo.related_texts?.includes(t.id)
    );
    
    res.json({
      success: true,
      testo: {
        ...testo,
        author_info: author,
        related_texts: relatedTexts
      }
    });
    
  } catch (error) {
    console.error('❌ Errore GET testo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero del testo'
    });
  }
});

// 📤 POST /api/letteratura/testi - Carica nuovo testo (solo docenti)
router.post('/testi', async (req, res) => {
  try {
    const {
      title,
      author,
      year,
      period,
      genre,
      level,
      description,
      full_text,
      literary_analysis,
      main_themes,
      keywords,
      author_bio,
      educational_notes,
      target_audience,
      tags,
      discussion_questions,
      vocabulary_focus
    } = req.body;
    
    // Validazione campi obbligatori
    if (!title || !author || !full_text || !level) {
      return res.status(400).json({
        success: false,
        error: 'Campi obbligatori mancanti: title, author, full_text, level'
      });
    }
    
    const db = await readDatabase();
    
    // Genera nuovo ID
    const newId = (db.testi_letterari?.length || 0) + 1;
    
    // Calcola statistiche automatiche
    const wordCount = full_text.split(/\s+/).length;
    const estimatedReadingTime = Math.ceil(wordCount / 200); // 200 parole/minuto
    const excerpt = description || full_text.substring(0, 200) + '...';
    
    // Crea nuovo testo
    const newTesto = {
      id: newId,
      title,
      author,
      year: year || new Date().getFullYear(),
      period: period || 'Contemporaneo',
      genre: genre || 'prosa',
      level,
      difficulty_level: level === 'A1' || level === 'A2' ? 1 : 
                       level === 'B1' || level === 'B2' ? 2 : 3,
      description,
      full_text,
      literary_analysis,
      main_themes: main_themes || [],
      keywords: keywords || [],
      excerpt,
      author_bio,
      educational_notes,
      target_audience,
      estimated_reading_time: estimatedReadingTime,
      word_count: wordCount,
      created_by: req.user?.email || 'docente@linguakai.it', // TODO: Auth
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      status: 'pending', // Sempre pending inizialmente
      tags: tags || [],
      language: 'italiano',
      discussion_questions: discussion_questions || [],
      vocabulary_focus: vocabulary_focus || [],
      exercises: [],
      multimedia_resources: [],
      related_texts: [],
      difficulty_indicators: {
        vocabulary: level === 'A1' || level === 'A2' ? 'base' : 
                   level === 'B1' || level === 'B2' ? 'intermedio' : 'avanzato',
        syntax: 'semplice',
        concepts: 'intermedi'
      }
    };
    
    // Aggiungi al database
    if (!db.testi_letterari) db.testi_letterari = [];
    db.testi_letterari.push(newTesto);
    
    // Salva database
    const saved = await writeDatabase(db);
    
    if (!saved) {
      return res.status(500).json({
        success: false,
        error: 'Errore nel salvataggio del testo'
      });
    }
    
    console.log('✅ Nuovo testo letterario caricato:', title);
    
    res.status(201).json({
      success: true,
      message: 'Testo caricato con successo e in attesa di moderazione',
      testo: newTesto
    });
    
  } catch (error) {
    console.error('❌ Errore POST testo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel caricamento del testo: ' + error.message
    });
  }
});

// ✏️ PUT /api/letteratura/testi/:id - Modifica testo esistente
router.put('/testi/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    
    const db = await readDatabase();
    const testoIndex = db.testi_letterari?.findIndex(t => t.id === parseInt(id));
    
    if (testoIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Testo non trovato'
      });
    }
    
    // Aggiorna il testo
    db.testi_letterari[testoIndex] = {
      ...db.testi_letterari[testoIndex],
      ...updates,
      updated_at: new Date().toISOString()
    };
    
    // Ricalcola statistiche se il testo è cambiato
    if (updates.full_text) {
      const wordCount = updates.full_text.split(/\s+/).length;
      db.testi_letterari[testoIndex].word_count = wordCount;
      db.testi_letterari[testoIndex].estimated_reading_time = Math.ceil(wordCount / 200);
    }
    
    const saved = await writeDatabase(db);
    
    if (!saved) {
      return res.status(500).json({
        success: false,
        error: 'Errore nel salvataggio delle modifiche'
      });
    }
    
    res.json({
      success: true,
      message: 'Testo aggiornato con successo',
      testo: db.testi_letterari[testoIndex]
    });
    
  } catch (error) {
    console.error('❌ Errore PUT testo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'aggiornamento del testo'
    });
  }
});

// 🗑️ DELETE /api/letteratura/testi/:id - Elimina testo
router.delete('/testi/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = await readDatabase();
    
    const testoIndex = db.testi_letterari?.findIndex(t => t.id === parseInt(id));
    
    if (testoIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Testo non trovato'
      });
    }
    
    // Rimuovi il testo
    const deletedTesto = db.testi_letterari.splice(testoIndex, 1)[0];
    
    const saved = await writeDatabase(db);
    
    if (!saved) {
      return res.status(500).json({
        success: false,
        error: 'Errore nell\'eliminazione del testo'
      });
    }
    
    res.json({
      success: true,
      message: 'Testo eliminato con successo',
      deleted_testo: deletedTesto
    });
    
  } catch (error) {
    console.error('❌ Errore DELETE testo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'eliminazione del testo'
    });
  }
});

// 📂 GET /api/letteratura/categories - Ottieni categorie
router.get('/categories', async (req, res) => {
  try {
    const db = await readDatabase();
    
    res.json({
      success: true,
      categories: db.categories || []
    });
    
  } catch (error) {
    console.error('❌ Errore GET categories:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero delle categorie'
    });
  }
});

// 👨‍🏫 GET /api/letteratura/teacher/my-texts - Testi del docente
router.get('/teacher/my-texts', async (req, res) => {
  try {
    const teacherEmail = req.user?.email || 'docente@linguakai.it'; // TODO: Auth
    const db = await readDatabase();
    
    const myTexts = db.testi_letterari?.filter(testo => 
      testo.created_by === teacherEmail
    ) || [];
    
    res.json({
      success: true,
      texts: myTexts,
      total: myTexts.length,
      stats: {
        pending: myTexts.filter(t => t.status === 'pending').length,
        approved: myTexts.filter(t => t.status === 'approved').length,
        rejected: myTexts.filter(t => t.status === 'rejected').length
      }
    });
    
  } catch (error) {
    console.error('❌ Errore GET my-texts:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero dei tuoi testi'
    });
  }
});

// 🔧 ADMIN ROUTES

// 🔍 GET /api/letteratura/admin/pending - Testi in attesa di moderazione
router.get('/admin/pending', async (req, res) => {
  try {
    const db = await readDatabase();
    
    const pendingTexts = db.testi_letterari?.filter(testo => 
      testo.status === 'pending'
    ) || [];
    
    res.json({
      success: true,
      pending_texts: pendingTexts,
      total: pendingTexts.length
    });
    
  } catch (error) {
    console.error('❌ Errore GET pending texts:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero dei testi in sospeso'
    });
  }
});

// ✅ POST /api/letteratura/admin/approve/:id - Approva testo
router.post('/admin/approve/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    
    const db = await readDatabase();
    const testoIndex = db.testi_letterari?.findIndex(t => t.id === parseInt(id));
    
    if (testoIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Testo non trovato'
      });
    }
    
    // Approva il testo
    db.testi_letterari[testoIndex].status = 'approved';
    db.testi_letterari[testoIndex].moderation_notes = notes || 'Approvato';
    db.testi_letterari[testoIndex].approved_at = new Date().toISOString();
    db.testi_letterari[testoIndex].approved_by = req.user?.email || 'admin@linguakai.it';
    
    const saved = await writeDatabase(db);
    
    if (!saved) {
      return res.status(500).json({
        success: false,
        error: 'Errore nel salvataggio dell\'approvazione'
      });
    }
    
    res.json({
      success: true,
      message: 'Testo approvato con successo',
      testo: db.testi_letterari[testoIndex]
    });
    
  } catch (error) {
    console.error('❌ Errore approvazione testo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'approvazione del testo'
    });
  }
});

// ❌ POST /api/letteratura/admin/reject/:id - Rifiuta testo
router.post('/admin/reject/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    
    const db = await readDatabase();
    const testoIndex = db.testi_letterari?.findIndex(t => t.id === parseInt(id));
    
    if (testoIndex === -1) {
      return res.status(404).json({
        success: false,
        error: 'Testo non trovato'
      });
    }
    
    // Rifiuta il testo
    db.testi_letterari[testoIndex].status = 'rejected';
    db.testi_letterari[testoIndex].rejection_reason = reason || 'Non specificato';
    db.testi_letterari[testoIndex].rejected_at = new Date().toISOString();
    db.testi_letterari[testoIndex].rejected_by = req.user?.email || 'admin@linguakai.it';
    
    const saved = await writeDatabase(db);
    
    if (!saved) {
      return res.status(500).json({
        success: false,
        error: 'Errore nel salvataggio del rifiuto'
      });
    }
    
    res.json({
      success: true,
      message: 'Testo rifiutato',
      testo: db.testi_letterari[testoIndex]
    });
    
  } catch (error) {
    console.error('❌ Errore rifiuto testo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel rifiuto del testo'
    });
  }
});

module.exports = router;