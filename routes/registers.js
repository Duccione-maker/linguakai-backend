// server/routes/registers.js
// API Routes per i Registri Linguistici
const express = require('express');
const router = express.Router();
const { databaseService } = require('../services/database');
const apiProxy = require('../services/apiProxy');

// Riferimento al client Supabase
const supabase = databaseService.supabase;

// =============================================
// SITUAZIONI
// =============================================

// GET /api/registers/situations - Ottieni tutte le situazioni
router.get('/situations', async (req, res) => {
  try {
    const { room_type, category, difficulty, is_active = true } = req.query;

    let query = supabase
      .from('linguistic_registers')
      .select('*')
      .order('sort_order', { ascending: true });

    if (room_type) query = query.eq('room_type', room_type);
    if (category) query = query.eq('category', category);
    if (difficulty) query = query.eq('difficulty', difficulty);
    if (is_active !== 'all') query = query.eq('is_active', is_active === 'true' || is_active === true);

    const { data, error } = await query;

    if (error) throw error;

    // Raggruppa per categoria
    const grouped = data.reduce((acc, situation) => {
      const cat = situation.category;
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(situation);
      return acc;
    }, {});

    console.log(`✅ Registers: ${data.length} situations fetched`);

    res.json({
      success: true,
      situations: data,
      grouped,
      total: data.length
    });

  } catch (error) {
    console.error('❌ Error fetching situations:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero delle situazioni',
      details: error.message
    });
  }
});

// GET /api/registers/situations/:id - Ottieni situazione specifica
router.get('/situations/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Check if id is a valid UUID format
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    let query = supabase
      .from('linguistic_registers')
      .select('*');

    // Query by UUID if valid, otherwise by situation_id
    if (isUUID) {
      query = query.eq('id', id);
    } else {
      query = query.eq('situation_id', id);
    }

    const { data, error } = await query.single();

    if (error) throw error;

    if (!data) {
      return res.status(404).json({
        success: false,
        error: 'Situazione non trovata'
      });
    }

    res.json({
      success: true,
      situation: data
    });

  } catch (error) {
    console.error('❌ Error fetching situation:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero della situazione',
      details: error.message
    });
  }
});

// GET /api/registers/rooms/:roomType - Ottieni situazioni per stanza
router.get('/rooms/:roomType', async (req, res) => {
  try {
    const { roomType } = req.params;

    if (!['medie', 'superiori'].includes(roomType)) {
      return res.status(400).json({
        success: false,
        error: 'Tipo stanza non valido. Usa: medie o superiori'
      });
    }

    const { data, error } = await supabase
      .from('linguistic_registers')
      .select('*')
      .eq('room_type', roomType)
      .eq('is_active', true)
      .order('category')
      .order('sort_order');

    if (error) throw error;

    // Raggruppa per categoria
    const categories = data.reduce((acc, situation) => {
      const cat = situation.category;
      if (!acc[cat]) {
        acc[cat] = {
          category: cat,
          situations: []
        };
      }
      acc[cat].situations.push(situation);
      return acc;
    }, {});

    res.json({
      success: true,
      room_type: roomType,
      categories: Object.values(categories),
      total: data.length
    });

  } catch (error) {
    console.error('❌ Error fetching room situations:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero delle situazioni della stanza',
      details: error.message
    });
  }
});

// =============================================
// SESSIONI E VALUTAZIONE
// =============================================

// POST /api/registers/sessions - Crea nuova sessione
router.post('/sessions', async (req, res) => {
  try {
    const { user_id, situation_id, phase, user_text } = req.body;

    if (!user_id || !situation_id || !phase || !user_text) {
      return res.status(400).json({
        success: false,
        error: 'Campi obbligatori: user_id, situation_id, phase, user_text'
      });
    }

    const { data, error } = await supabase
      .from('register_sessions')
      .insert({
        user_id,
        situation_id,
        phase,
        user_text,
        is_completed: false
      })
      .select()
      .single();

    if (error) throw error;

    console.log(`✅ Session created: ${data.id}`);

    res.status(201).json({
      success: true,
      session: data
    });

  } catch (error) {
    console.error('❌ Error creating session:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella creazione della sessione',
      details: error.message
    });
  }
});

// POST /api/registers/evaluate - Valuta testo utente
router.post('/evaluate', async (req, res) => {
  try {
    const { session_id, situation_id, user_text, phase } = req.body;

    if (!situation_id || !user_text) {
      return res.status(400).json({
        success: false,
        error: 'Campi obbligatori: situation_id, user_text'
      });
    }

    // Recupera la situazione per i criteri di valutazione
    // Check if situation_id is a valid UUID format
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(situation_id);

    let sitQuery = supabase.from('linguistic_registers').select('*');
    sitQuery = isUUID ? sitQuery.eq('id', situation_id) : sitQuery.eq('situation_id', situation_id);

    const { data: situation, error: sitError } = await sitQuery.single();

    if (sitError || !situation) {
      return res.status(404).json({
        success: false,
        error: 'Situazione non trovata'
      });
    }

    // Costruisci il prompt di valutazione
    const evaluationPrompt = buildEvaluationPrompt(situation, user_text, phase);

    // Chiama Claude per la valutazione (noCache per evitare risposte duplicate)
    const response = await apiProxy.claudeChat(evaluationPrompt, {
      model: 'claude-sonnet-4-5-20250929',
      temperature: 0.3,
      maxTokens: 2000,
      noCache: true
    });

    // Parse della risposta AI
    let evaluation;
    try {
      // Cerca JSON nella risposta
      const jsonMatch = response.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        evaluation = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON found in response');
      }
    } catch (parseError) {
      console.warn('Could not parse AI response as JSON, using text response');
      evaluation = {
        score: 70,
        feedback: response.content,
        strengths: [],
        improvements: [],
        corrections: []
      };
    }

    // Se c'è una sessione, aggiornala
    if (session_id) {
      const pointsEarned = calculatePoints(evaluation.score, phase, situation.points_reward);

      await supabase
        .from('register_sessions')
        .update({
          ai_evaluation: evaluation,
          score: evaluation.score,
          feedback: evaluation.feedback,
          strengths: evaluation.strengths || [],
          improvements: evaluation.improvements || [],
          corrections: evaluation.corrections || [],
          points_earned: pointsEarned,
          is_completed: true,
          completed_at: new Date().toISOString()
        })
        .eq('id', session_id);
    }

    console.log(`✅ Evaluation completed: score ${evaluation.score}`);

    res.json({
      success: true,
      evaluation: {
        ...evaluation,
        points_earned: calculatePoints(evaluation.score, phase, situation.points_reward)
      }
    });

  } catch (error) {
    console.error('❌ Error evaluating text:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella valutazione del testo',
      details: error.message
    });
  }
});

// GET /api/registers/progress/:userId - Ottieni progresso utente
router.get('/progress/:userId', async (req, res) => {
  try {
    const { userId } = req.params;

    const { data, error } = await supabase
      .from('register_progress')
      .select(`
        *,
        situation:linguistic_registers(title, room_type, category, difficulty)
      `)
      .eq('user_id', userId);

    if (error) throw error;

    // Calcola statistiche
    const stats = {
      total_situations_attempted: data.length,
      guided_completed: data.filter(p => p.guided_completed).length,
      autonomous_completed: data.filter(p => p.autonomous_completed).length,
      total_points: data.reduce((sum, p) => sum + (p.total_points_earned || 0), 0),
      average_score: data.length > 0
        ? Math.round(data.reduce((sum, p) => sum + (p.best_score || 0), 0) / data.length)
        : 0
    };

    res.json({
      success: true,
      progress: data,
      stats
    });

  } catch (error) {
    console.error('❌ Error fetching progress:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero del progresso',
      details: error.message
    });
  }
});

// GET /api/registers/sessions/:userId - Ottieni sessioni utente
router.get('/sessions/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const { situation_id, limit = 10 } = req.query;

    let query = supabase
      .from('register_sessions')
      .select(`
        *,
        situation:linguistic_registers(title, room_type, category)
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(parseInt(limit));

    if (situation_id) {
      query = query.eq('situation_id', situation_id);
    }

    const { data, error } = await query;

    if (error) throw error;

    res.json({
      success: true,
      sessions: data,
      total: data.length
    });

  } catch (error) {
    console.error('❌ Error fetching sessions:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel recupero delle sessioni',
      details: error.message
    });
  }
});

// =============================================
// ADMIN ROUTES
// =============================================

// POST /api/registers/admin/situations - Crea nuova situazione
router.post('/admin/situations', async (req, res) => {
  try {
    const situationData = req.body;

    // Validazione campi obbligatori
    const required = ['situation_id', 'room_type', 'category', 'title', 'description',
                      'context_story', 'register_type', 'example_text', 'difficulty', 'qcer_level'];
    const missing = required.filter(field => !situationData[field]);

    if (missing.length > 0) {
      return res.status(400).json({
        success: false,
        error: `Campi obbligatori mancanti: ${missing.join(', ')}`
      });
    }

    const { data, error } = await supabase
      .from('linguistic_registers')
      .insert(situationData)
      .select()
      .single();

    if (error) throw error;

    console.log(`✅ Situation created: ${data.situation_id}`);

    res.status(201).json({
      success: true,
      situation: data
    });

  } catch (error) {
    console.error('❌ Error creating situation:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella creazione della situazione',
      details: error.message
    });
  }
});

// PUT /api/registers/admin/situations/:id - Aggiorna situazione
router.put('/admin/situations/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // Check if id is UUID or situation_id string
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    let query = supabase
      .from('linguistic_registers')
      .update(updates);

    if (isUUID) {
      query = query.eq('id', id);
    } else {
      query = query.eq('situation_id', id);
    }

    const { data, error } = await query.select().single();

    if (error) throw error;

    res.json({
      success: true,
      situation: data
    });

  } catch (error) {
    console.error('❌ Error updating situation:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'aggiornamento della situazione',
      details: error.message
    });
  }
});

// DELETE /api/registers/admin/situations/:id - Elimina situazione
router.delete('/admin/situations/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Check if id is UUID or situation_id string
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    let query = supabase
      .from('linguistic_registers')
      .delete();

    if (isUUID) {
      query = query.eq('id', id);
    } else {
      query = query.eq('situation_id', id);
    }

    const { error } = await query;

    if (error) throw error;

    res.json({
      success: true,
      message: 'Situazione eliminata con successo'
    });

  } catch (error) {
    console.error('❌ Error deleting situation:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'eliminazione della situazione',
      details: error.message
    });
  }
});

// POST /api/registers/admin/seed - Popola database con situazioni iniziali
router.post('/admin/seed', async (req, res) => {
  try {
    const { situations } = req.body;

    if (!situations || !Array.isArray(situations)) {
      return res.status(400).json({
        success: false,
        error: 'Fornire un array di situazioni'
      });
    }

    const { data, error } = await supabase
      .from('linguistic_registers')
      .upsert(situations, { onConflict: 'situation_id' })
      .select();

    if (error) throw error;

    console.log(`✅ Seeded ${data.length} situations`);

    res.json({
      success: true,
      seeded: data.length,
      situations: data
    });

  } catch (error) {
    console.error('❌ Error seeding situations:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel seeding delle situazioni',
      details: error.message
    });
  }
});

// =============================================
// HELPER FUNCTIONS
// =============================================

function buildEvaluationPrompt(situation, userText, phase) {
  const isGuided = phase === 'guidata';

  return `Sei un insegnante di italiano esperto nella valutazione di testi scritti per studenti stranieri.

CONTESTO SITUAZIONE:
- Titolo: ${situation.title}
- Registro richiesto: ${situation.register_type}
- Livello QCER: ${situation.qcer_level}
- Difficoltà: ${situation.difficulty}

STORIA/SCENARIO:
${situation.context_story}

ELEMENTI CHIAVE DA INCLUDERE:
${JSON.stringify(situation.key_elements || [], null, 2)}

CRITERI DI VALUTAZIONE:
${situation.evaluation_criteria ? JSON.stringify(situation.evaluation_criteria, null, 2) : `
- Adeguatezza del registro (formale/informale)
- Completezza dei contenuti richiesti
- Correttezza grammaticale
- Coerenza e coesione
- Appropriatezza lessicale
`}

ESEMPIO DI TESTO CORRETTO:
${situation.example_text}

TESTO DELLO STUDENTE DA VALUTARE:
"""
${userText}
"""

${isGuided ? 'Nota: Questa è la FASE GUIDATA - sii incoraggiante e fornisci suggerimenti costruttivi.' : 'Nota: Questa è la FASE AUTONOMA - valuta in modo più rigoroso.'}

Rispondi ESCLUSIVAMENTE con un JSON valido nel seguente formato:
{
  "score": <numero da 0 a 100>,
  "feedback": "<feedback generale in italiano, 2-3 frasi>",
  "strengths": ["<punto di forza 1>", "<punto di forza 2>"],
  "improvements": ["<area di miglioramento 1>", "<area di miglioramento 2>"],
  "corrections": [
    {
      "original": "<testo originale con errore>",
      "corrected": "<versione corretta>",
      "explanation": "<spiegazione breve>"
    }
  ],
  "register_appropriateness": "<commento sull'adeguatezza del registro>",
  "key_elements_present": ["<elemento presente 1>", "<elemento presente 2>"],
  "key_elements_missing": ["<elemento mancante 1>"]
}`;
}

function calculatePoints(score, phase, baseReward = 50) {
  // Fase guidata: max 50% dei punti base
  // Fase autonoma: fino al 100% dei punti base
  const phaseMultiplier = phase === 'guidata' ? 0.5 : 1;
  const scoreMultiplier = score / 100;

  return Math.round(baseReward * phaseMultiplier * scoreMultiplier);
}

module.exports = router;
