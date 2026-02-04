// server/routes/adaptive-test.js
// API Routes per Test Adattivo CAT

const express = require('express');
const router = express.Router();
const { databaseService } = require('../services/database');
const adaptiveTestAI = require('../services/adaptive-test-ai');

const supabase = databaseService.supabase;

// Configurazione
const CONFIG = {
  BATCH_SIZE: 4,
  COMPRENSIONE_PER_BATCH: 2,
  GRAMMATICA_PER_BATCH: 2,
  MIN_QUESTIONS: 12,
  MAX_QUESTIONS: 20,
  WRITING_PROMPTS: 2,
  STARTING_LEVEL: 'A2'
};

// =============================================
// INIZIALIZZAZIONE TEST ADATTIVO
// =============================================

/**
 * POST /api/test/adaptive/start
 * Inizia una nuova sessione di test adattivo
 */
router.post('/start', async (req, res) => {
  try {
    const { user_id } = req.body;

    if (!user_id) {
      return res.status(400).json({
        success: false,
        error: 'user_id richiesto'
      });
    }

    // Verifica se esiste già un test completato
    const { data: existingResult } = await supabase
      .from('user_test_results')
      .select('id')
      .eq('user_id', user_id)
      .single();

    if (existingResult) {
      return res.status(400).json({
        success: false,
        error: 'Test già completato',
        redirect: '/dashboard'
      });
    }

    // Cerca sessione in corso
    const { data: existingSession } = await supabase
      .from('test_sessions')
      .select('*')
      .eq('user_id', user_id)
      .eq('status', 'in_progress')
      .single();

    if (existingSession) {
      // Riprendi sessione esistente
      const questions = await fetchQuestionsForSession(existingSession);
      return res.json({
        success: true,
        session: existingSession,
        questions: questions,
        resumed: true
      });
    }

    // Crea nuova sessione adattiva
    const { data: newSession, error } = await supabase
      .from('test_sessions')
      .insert({
        user_id: user_id,
        test_type: 'adaptive',
        current_level: CONFIG.STARTING_LEVEL,
        starting_level: CONFIG.STARTING_LEVEL,
        current_phase: 'adaptive',
        status: 'in_progress',
        questions_answered: [],
        grammatica_answered: [],
        scrittura_answered: [],
        ai_decisions: [],
        batch_number: 1
      })
      .select()
      .single();

    if (error) throw error;

    // Carica primo batch di domande
    const firstBatch = await fetchMixedBatch(
      CONFIG.STARTING_LEVEL,
      CONFIG.COMPRENSIONE_PER_BATCH,
      CONFIG.GRAMMATICA_PER_BATCH,
      []
    );

    console.log(`✅ Test adattivo iniziato per user ${user_id}, livello ${CONFIG.STARTING_LEVEL}`);

    res.json({
      success: true,
      session: newSession,
      questions: firstBatch,
      config: {
        batch_size: CONFIG.BATCH_SIZE,
        min_questions: CONFIG.MIN_QUESTIONS,
        max_questions: CONFIG.MAX_QUESTIONS
      }
    });

  } catch (error) {
    console.error('❌ Errore start test adattivo:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'avvio del test',
      details: error.message
    });
  }
});

// =============================================
// SALVATAGGIO RISPOSTE E DECISIONE AI
// =============================================

/**
 * POST /api/test/adaptive/answer
 * Salva una risposta
 */
router.post('/answer', async (req, res) => {
  try {
    const { session_id, question_id, answer, time_seconds, question_type } = req.body;

    if (!session_id || !question_id || !answer) {
      return res.status(400).json({
        success: false,
        error: 'Campi richiesti: session_id, question_id, answer'
      });
    }

    // Recupera sessione
    const { data: session, error: sessionError } = await supabase
      .from('test_sessions')
      .select('*')
      .eq('id', session_id)
      .single();

    if (sessionError || !session) {
      return res.status(404).json({
        success: false,
        error: 'Sessione non trovata'
      });
    }

    // Determina in quale array salvare
    const fieldName = question_type === 'grammatica' ? 'grammatica_answered' : 'questions_answered';
    const currentAnswers = session[fieldName] || [];

    // Rimuovi risposta precedente se esiste
    const filteredAnswers = currentAnswers.filter(a => a.question_id !== question_id);

    // Aggiungi nuova risposta
    const updatedAnswers = [
      ...filteredAnswers,
      {
        question_id,
        answer,
        time_seconds: time_seconds || 0,
        timestamp: new Date().toISOString()
      }
    ];

    // Aggiorna sessione
    const { error: updateError } = await supabase
      .from('test_sessions')
      .update({
        [fieldName]: updatedAnswers,
        updated_at: new Date().toISOString()
      })
      .eq('id', session_id);

    if (updateError) throw updateError;

    res.json({
      success: true,
      answers_count: updatedAnswers.length
    });

  } catch (error) {
    console.error('❌ Errore salvataggio risposta:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel salvataggio',
      details: error.message
    });
  }
});

/**
 * POST /api/test/adaptive/decide
 * Dopo ogni batch, chiede all'AI di decidere il prossimo livello
 */
router.post('/decide', async (req, res) => {
  try {
    const { session_id } = req.body;

    if (!session_id) {
      return res.status(400).json({
        success: false,
        error: 'session_id richiesto'
      });
    }

    // Recupera sessione completa
    const { data: session, error: sessionError } = await supabase
      .from('test_sessions')
      .select('*')
      .eq('id', session_id)
      .single();

    if (sessionError || !session) {
      return res.status(404).json({
        success: false,
        error: 'Sessione non trovata'
      });
    }

    // Recupera tutte le domande risposte
    const allAnsweredIds = [
      ...(session.questions_answered || []).map(a => a.question_id),
      ...(session.grammatica_answered || []).map(a => a.question_id)
    ];

    // Carica domande dal DB per verificare risposte corrette
    const allQuestions = await fetchQuestionsById(allAnsweredIds);

    // Prepara risposte recenti (ultimo batch)
    const recentAnswers = getRecentBatchAnswers(session, CONFIG.BATCH_SIZE);

    // Costruisci stato test
    const testState = adaptiveTestAI.buildTestState(session, recentAnswers, allQuestions);

    // Chiedi decisione all'AI
    const decision = await adaptiveTestAI.decideNextLevel(testState);

    // Salva decisione nella sessione
    const aiDecisions = session.ai_decisions || [];
    aiDecisions.push({
      batch_number: session.batch_number || 1,
      ...decision,
      timestamp: new Date().toISOString()
    });

    // Aggiorna sessione
    const updateData = {
      ai_decisions: aiDecisions,
      current_level: decision.next_level,
      batch_number: (session.batch_number || 1) + 1,
      updated_at: new Date().toISOString()
    };

    // Se FINALIZE, passa alla fase scrittura
    if (decision.decision === 'FINALIZE') {
      updateData.current_phase = 'scrittura';
      updateData.adaptive_final_level = decision.final_level;
    }

    await supabase
      .from('test_sessions')
      .update(updateData)
      .eq('id', session_id);

    // Se non FINALIZE, carica prossimo batch
    let nextQuestions = null;
    if (decision.decision !== 'FINALIZE') {
      nextQuestions = await fetchMixedBatch(
        decision.next_level,
        CONFIG.COMPRENSIONE_PER_BATCH,
        CONFIG.GRAMMATICA_PER_BATCH,
        allAnsweredIds
      );
    } else {
      // Carica prompt scrittura
      nextQuestions = await fetchWritingPrompts(decision.final_level, CONFIG.WRITING_PROMPTS);
    }

    console.log(`🎯 Decisione AI: ${decision.decision} -> ${decision.next_level} (${decision.reasoning})`);

    res.json({
      success: true,
      decision: decision,
      next_questions: nextQuestions,
      test_state: {
        questions_answered: testState.questions_answered,
        current_level: decision.next_level,
        is_finalized: decision.decision === 'FINALIZE'
      }
    });

  } catch (error) {
    console.error('❌ Errore decisione AI:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella decisione',
      details: error.message
    });
  }
});

// =============================================
// SCRITTURA E FINALIZZAZIONE
// =============================================

/**
 * POST /api/test/adaptive/writing
 * Salva e valuta risposta scrittura
 */
router.post('/writing', async (req, res) => {
  try {
    const { session_id, user_id, prompt_id, written_text, time_seconds } = req.body;

    if (!session_id || !user_id || !prompt_id || !written_text) {
      return res.status(400).json({
        success: false,
        error: 'Campi richiesti: session_id, user_id, prompt_id, written_text'
      });
    }

    // Recupera prompt per valutazione
    const { data: prompt } = await supabase
      .from('entrance_test_scrittura')
      .select('*')
      .eq('id', prompt_id)
      .single();

    // Recupera sessione per livello
    const { data: session } = await supabase
      .from('test_sessions')
      .select('adaptive_final_level')
      .eq('id', session_id)
      .single();

    const expectedLevel = session?.adaptive_final_level || 'A2';

    // Valuta con AI (usa il servizio esistente)
    const { evaluateWriting } = require('../api/aiWritingService');
    let aiEvaluation = null;

    try {
      aiEvaluation = await evaluateWriting(written_text, prompt, expectedLevel);
    } catch (evalError) {
      console.warn('Valutazione AI fallita, uso fallback');
      aiEvaluation = {
        scores: { grammar: 0.5, vocabulary: 0.5, coherence: 0.5, task_completion: 0.5 },
        overall_score: 0.5,
        estimated_level: expectedLevel,
        feedback: { summary: 'Valutazione non disponibile' }
      };
    }

    // Conta parole
    const wordCount = written_text.trim().split(/\s+/).filter(w => w.length > 0).length;

    // Salva risposta
    const { data: writingResponse, error: writeError } = await supabase
      .from('entrance_test_writing_responses')
      .insert({
        session_id,
        user_id,
        question_id: prompt_id,
        written_response: written_text,
        word_count: wordCount,
        ai_evaluation: aiEvaluation.scores,
        ai_feedback: aiEvaluation.feedback?.summary,
        writing_score: aiEvaluation.overall_score,
        estimated_level: aiEvaluation.estimated_level,
        time_seconds: time_seconds || 0
      })
      .select()
      .single();

    if (writeError) throw writeError;

    // Aggiorna sessione
    const { data: currentSession } = await supabase
      .from('test_sessions')
      .select('scrittura_answered')
      .eq('id', session_id)
      .single();

    const scritturaAnswered = currentSession?.scrittura_answered || [];
    scritturaAnswered.push({
      question_id: prompt_id,
      response_id: writingResponse.id,
      score: aiEvaluation.overall_score,
      estimated_level: aiEvaluation.estimated_level,
      timestamp: new Date().toISOString()
    });

    await supabase
      .from('test_sessions')
      .update({
        scrittura_answered: scritturaAnswered,
        updated_at: new Date().toISOString()
      })
      .eq('id', session_id);

    res.json({
      success: true,
      evaluation: aiEvaluation,
      response_id: writingResponse.id
    });

  } catch (error) {
    console.error('❌ Errore salvataggio scrittura:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nel salvataggio scrittura',
      details: error.message
    });
  }
});

/**
 * POST /api/test/adaptive/finalize
 * Finalizza il test e calcola risultato
 */
router.post('/finalize', async (req, res) => {
  try {
    const { session_id, user_id } = req.body;

    if (!session_id || !user_id) {
      return res.status(400).json({
        success: false,
        error: 'session_id e user_id richiesti'
      });
    }

    // Recupera sessione completa
    const { data: session, error: sessionError } = await supabase
      .from('test_sessions')
      .select('*')
      .eq('id', session_id)
      .single();

    if (sessionError || !session) {
      return res.status(404).json({
        success: false,
        error: 'Sessione non trovata'
      });
    }

    // Calcola punteggi
    const adaptiveLevel = session.adaptive_final_level || session.current_level;

    // Calcola score comprensione + grammatica
    const allAnsweredIds = [
      ...(session.questions_answered || []).map(a => a.question_id),
      ...(session.grammatica_answered || []).map(a => a.question_id)
    ];
    const allQuestions = await fetchQuestionsById(allAnsweredIds);

    let correctCount = 0;
    [...(session.questions_answered || []), ...(session.grammatica_answered || [])].forEach(answer => {
      const question = allQuestions.find(q => q.id === answer.question_id);
      if (question && answer.answer === question.correct_answer) {
        correctCount++;
      }
    });

    const adaptiveScore = allAnsweredIds.length > 0 ? correctCount / allAnsweredIds.length : 0;

    // Calcola score scrittura
    const scritturaResponses = session.scrittura_answered || [];
    const writingScore = scritturaResponses.length > 0
      ? scritturaResponses.reduce((sum, r) => sum + (r.score || 0), 0) / scritturaResponses.length
      : 0;

    // Calcola livello finale: 80% adattivo, 20% scrittura
    const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
    const adaptiveLevelIndex = CEFR_LEVELS.indexOf(adaptiveLevel);

    // Aggiustamento basato su scrittura
    let finalLevelIndex = adaptiveLevelIndex;
    if (writingScore >= 0.8 && adaptiveLevelIndex < CEFR_LEVELS.length - 1) {
      finalLevelIndex = Math.min(adaptiveLevelIndex + 1, CEFR_LEVELS.length - 1);
    } else if (writingScore < 0.4 && adaptiveLevelIndex > 0) {
      finalLevelIndex = Math.max(adaptiveLevelIndex - 1, 0);
    }

    const finalLevel = CEFR_LEVELS[finalLevelIndex];

    // Mappa cinture
    const beltMap = {
      'A1': 'bianca',
      'A2': 'gialla',
      'B1': 'arancione',
      'B2': 'verde',
      'C1': 'blu',
      'C2': 'marrone'
    };

    // Calcola durata
    const startTime = new Date(session.created_at);
    const endTime = new Date();
    const durationMinutes = Math.round((endTime - startTime) / 60000);

    // Confidence basata su convergenza
    const aiDecisions = session.ai_decisions || [];
    const oscillations = countOscillations(aiDecisions.map(d => d.next_level));
    const confidence = Math.max(0.5, Math.min(0.95, 0.85 - (oscillations * 0.1)));

    // Analisi dettagliata
    const aiAnalysis = {
      adaptive: {
        questions_answered: allAnsweredIds.length,
        correct: correctCount,
        accuracy: adaptiveScore,
        final_level: adaptiveLevel,
        decisions: aiDecisions.length
      },
      scrittura: {
        prompts_completed: scritturaResponses.length,
        average_score: writingScore
      },
      overall: {
        adaptive_weight: 0.8,
        writing_weight: 0.2,
        final_level: finalLevel
      }
    };

    // Salva risultato
    const { data: result, error: resultError } = await supabase
      .from('user_test_results')
      .insert({
        user_id,
        comprensione_level: adaptiveLevel,
        grammatica_level: adaptiveLevel,
        scrittura_level: getWritingLevel(writingScore),
        final_level: finalLevel,
        final_confidence: confidence,
        assigned_belt: beltMap[finalLevel],
        test_duration_minutes: durationMinutes,
        ai_analysis: aiAnalysis,
        is_retake: false,
        test_type: 'adaptive'
      })
      .select()
      .single();

    if (resultError) throw resultError;

    // Aggiorna sessione
    await supabase
      .from('test_sessions')
      .update({
        status: 'completed',
        current_phase: 'completed',
        completed_at: endTime.toISOString()
      })
      .eq('id', session_id);

    // Aggiorna profilo studente
    await supabase
      .from('student_profiles')
      .update({
        current_level: finalLevel,
        current_belt: beltMap[finalLevel]
      })
      .eq('user_id', user_id);

    // Aggiorna status profilo
    await supabase
      .from('profiles')
      .update({
        status: 'active',
        updated_at: endTime.toISOString()
      })
      .eq('id', user_id);

    console.log(`✅ Test adattivo completato: ${finalLevel} (${beltMap[finalLevel]})`);

    res.json({
      success: true,
      result: result
    });

  } catch (error) {
    console.error('❌ Errore finalizzazione:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella finalizzazione',
      details: error.message
    });
  }
});

// =============================================
// HELPER FUNCTIONS
// =============================================

/**
 * Carica batch misto di domande
 */
async function fetchMixedBatch(level, comprensione, grammatica, excludeIds = []) {
  const questions = [];

  // Carica domande comprensione
  let compQuery = supabase
    .from('entrance_test_questions')
    .select('*, question_source: "comprensione"')
    .eq('cefr_level', level)
    .eq('is_active', true)
    .limit(comprensione + 5); // Extra per esclusioni

  if (excludeIds.length > 0) {
    compQuery = compQuery.not('id', 'in', `(${excludeIds.join(',')})`);
  }

  const { data: compQuestions } = await compQuery;

  // Carica domande grammatica
  let gramQuery = supabase
    .from('entrance_test_grammatica')
    .select('*, question_source: "grammatica"')
    .eq('cefr_level', level)
    .eq('is_active', true)
    .limit(grammatica + 5);

  if (excludeIds.length > 0) {
    gramQuery = gramQuery.not('id', 'in', `(${excludeIds.join(',')})`);
  }

  const { data: gramQuestions } = await gramQuery;

  // Mescola e limita
  const selectedComp = shuffleArray(compQuestions || []).slice(0, comprensione);
  const selectedGram = shuffleArray(gramQuestions || []).slice(0, grammatica);

  // Combina e mescola
  questions.push(
    ...selectedComp.map(q => ({ ...q, question_type: 'comprensione' })),
    ...selectedGram.map(q => ({ ...q, question_type: 'grammatica' }))
  );

  return shuffleArray(questions);
}

/**
 * Carica prompt scrittura
 */
async function fetchWritingPrompts(level, count) {
  const { data } = await supabase
    .from('entrance_test_scrittura')
    .select('*')
    .eq('cefr_level', level)
    .eq('is_active', true)
    .limit(count);

  return data || [];
}

/**
 * Carica domande per ID
 */
async function fetchQuestionsById(ids) {
  if (!ids || ids.length === 0) return [];

  const { data: compQuestions } = await supabase
    .from('entrance_test_questions')
    .select('*')
    .in('id', ids);

  const { data: gramQuestions } = await supabase
    .from('entrance_test_grammatica')
    .select('*')
    .in('id', ids);

  return [...(compQuestions || []), ...(gramQuestions || [])];
}

/**
 * Carica domande per sessione esistente
 */
async function fetchQuestionsForSession(session) {
  // Logica per riprendere dove l'utente si è fermato
  const answeredIds = [
    ...(session.questions_answered || []).map(a => a.question_id),
    ...(session.grammatica_answered || []).map(a => a.question_id)
  ];

  return fetchMixedBatch(
    session.current_level,
    CONFIG.COMPRENSIONE_PER_BATCH,
    CONFIG.GRAMMATICA_PER_BATCH,
    answeredIds
  );
}

/**
 * Ottieni risposte recenti (ultimo batch)
 */
function getRecentBatchAnswers(session, batchSize) {
  const allAnswers = [
    ...(session.questions_answered || []),
    ...(session.grammatica_answered || [])
  ].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  return allAnswers.slice(0, batchSize);
}

/**
 * Conta oscillazioni nei livelli
 */
function countOscillations(levels) {
  if (levels.length < 3) return 0;

  let oscillations = 0;
  for (let i = 2; i < levels.length; i++) {
    if (levels[i] === levels[i - 2] && levels[i] !== levels[i - 1]) {
      oscillations++;
    }
  }
  return oscillations;
}

/**
 * Converti score scrittura in livello
 */
function getWritingLevel(score) {
  if (score >= 0.9) return 'C2';
  if (score >= 0.8) return 'C1';
  if (score >= 0.7) return 'B2';
  if (score >= 0.6) return 'B1';
  if (score >= 0.5) return 'A2';
  return 'A1';
}

/**
 * Mescola array (Fisher-Yates)
 */
function shuffleArray(array) {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

module.exports = router;
