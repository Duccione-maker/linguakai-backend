// server/services/adaptive-test-ai.js
// Servizio AI per decisioni test adattivo CAT

const apiProxy = require('./apiProxy');

// Livelli QCER in ordine
const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// Configurazione soglie
const CONFIG = {
  BATCH_SIZE: 4,              // Domande per batch
  MIN_QUESTIONS: 12,          // Minimo domande totali
  MAX_QUESTIONS: 28,          // Massimo domande totali
  LEVEL_UP_THRESHOLD: 0.75,   // >= 75% per salire
  LEVEL_DOWN_THRESHOLD: 0.50, // < 50% per scendere
  STABILITY_COUNT: 2,         // Batch consecutivi per convergenza
  MAX_OSCILLATIONS: 3         // Max cambi livello prima di forzare stop
};

/**
 * Servizio AI per decisioni test adattivo
 */
const adaptiveTestAI = {

  /**
   * Costruisce lo stato del test per l'AI
   */
  buildTestState(session, recentAnswers, allQuestions) {
    const questionsAnswered = (session.questions_answered?.length || 0) +
                              (session.grammatica_answered?.length || 0);

    // Calcola performance per livello
    const performanceByLevel = this.calculatePerformanceByLevel(session, allQuestions);

    // Calcola performance batch recente
    const recentBatch = this.calculateRecentBatchPerformance(recentAnswers, allQuestions);

    // Storico livelli
    const levelHistory = session.ai_decisions?.map(d => d.level) || [session.current_level || 'A2'];

    // Conta oscillazioni
    const oscillations = this.countOscillations(levelHistory);

    return {
      current_level: session.current_level || 'A2',
      questions_answered: questionsAnswered,
      recent_batch: recentBatch,
      performance_by_level: performanceByLevel,
      level_history: levelHistory,
      oscillations: oscillations,
      min_questions: CONFIG.MIN_QUESTIONS,
      max_questions: CONFIG.MAX_QUESTIONS,
      questions_remaining: CONFIG.MAX_QUESTIONS - questionsAnswered
    };
  },

  /**
   * Calcola performance per ogni livello testato
   */
  calculatePerformanceByLevel(session, allQuestions) {
    const performance = {};

    // Unisci tutte le risposte
    const allAnswers = [
      ...(session.questions_answered || []),
      ...(session.grammatica_answered || [])
    ];

    allAnswers.forEach(answer => {
      const question = allQuestions.find(q => q.id === answer.question_id);
      if (!question) return;

      const level = question.cefr_level;
      if (!performance[level]) {
        performance[level] = { correct: 0, total: 0, accuracy: 0 };
      }

      performance[level].total++;
      if (answer.answer === question.correct_answer) {
        performance[level].correct++;
      }
      performance[level].accuracy = performance[level].correct / performance[level].total;
    });

    return performance;
  },

  /**
   * Calcola performance delle ultime N risposte
   */
  calculateRecentBatchPerformance(recentAnswers, allQuestions) {
    if (!recentAnswers || recentAnswers.length === 0) {
      return { correct: 0, total: 0, accuracy: 0, avg_time_seconds: 0 };
    }

    let correct = 0;
    let totalTime = 0;

    recentAnswers.forEach(answer => {
      const question = allQuestions.find(q => q.id === answer.question_id);
      if (question && answer.answer === question.correct_answer) {
        correct++;
      }
      totalTime += answer.time_seconds || 0;
    });

    return {
      correct: correct,
      total: recentAnswers.length,
      accuracy: correct / recentAnswers.length,
      avg_time_seconds: Math.round(totalTime / recentAnswers.length)
    };
  },

  /**
   * Conta oscillazioni tra livelli (es. B1->B2->B1->B2 = 3)
   */
  countOscillations(levelHistory) {
    if (levelHistory.length < 3) return 0;

    let oscillations = 0;
    for (let i = 2; i < levelHistory.length; i++) {
      // Se il livello corrente è uguale a 2 posizioni fa ma diverso dalla precedente
      if (levelHistory[i] === levelHistory[i - 2] && levelHistory[i] !== levelHistory[i - 1]) {
        oscillations++;
      }
    }
    return oscillations;
  },

  /**
   * Ottieni indice livello QCER
   */
  getLevelIndex(level) {
    return CEFR_LEVELS.indexOf(level);
  },

  /**
   * Ottieni livello successivo
   */
  getNextLevel(currentLevel) {
    const idx = this.getLevelIndex(currentLevel);
    if (idx < CEFR_LEVELS.length - 1) {
      return CEFR_LEVELS[idx + 1];
    }
    return currentLevel;
  },

  /**
   * Ottieni livello precedente
   */
  getPreviousLevel(currentLevel) {
    const idx = this.getLevelIndex(currentLevel);
    if (idx > 0) {
      return CEFR_LEVELS[idx - 1];
    }
    return currentLevel;
  },

  /**
   * Decisione AI per il prossimo livello
   */
  async decideNextLevel(testState) {
    try {
      // Prima prova con logica deterministica per casi semplici
      const quickDecision = this.tryQuickDecision(testState);
      if (quickDecision) {
        console.log('🎯 Quick decision:', quickDecision.decision, '->', quickDecision.next_level);
        return quickDecision;
      }

      // Altrimenti chiedi all'AI per casi complessi
      const prompt = this.buildDecisionPrompt(testState);

      const response = await apiProxy.claudeChat(prompt, {
        model: 'claude-sonnet-4-5-20250929',
        maxTokens: 600,
        temperature: 0.2,
        noCache: true
      });

      const decision = this.parseAIDecision(response.content, testState);
      console.log('🤖 AI decision:', decision.decision, '->', decision.next_level);

      return decision;

    } catch (error) {
      console.error('❌ Errore decisione AI:', error);
      // Fallback a decisione deterministica
      return this.fallbackDecision(testState);
    }
  },

  /**
   * Decisione rapida per casi semplici (senza AI)
   */
  tryQuickDecision(testState) {
    const { current_level, recent_batch, questions_answered, oscillations, level_history } = testState;
    const accuracy = recent_batch.accuracy;

    // Caso 1: Troppe oscillazioni - forza finalizzazione
    if (oscillations >= CONFIG.MAX_OSCILLATIONS) {
      const lowerLevel = this.getMostFrequentLevel(level_history);
      return {
        decision: 'FINALIZE',
        next_level: lowerLevel,
        final_level: lowerLevel,
        confidence: 0.70,
        reasoning: `Troppe oscillazioni (${oscillations}), livello stabilizzato su ${lowerLevel}`,
        question_types: ['comprensione', 'grammatica']
      };
    }

    // Caso 2: Max domande raggiunte
    if (questions_answered >= CONFIG.MAX_QUESTIONS) {
      return {
        decision: 'FINALIZE',
        next_level: current_level,
        final_level: current_level,
        confidence: 0.75,
        reasoning: 'Raggiunto numero massimo di domande',
        question_types: ['comprensione', 'grammatica']
      };
    }

    // Caso 3: Già al livello massimo con alta accuratezza
    if (current_level === 'C2' && accuracy >= CONFIG.LEVEL_UP_THRESHOLD) {
      if (questions_answered >= CONFIG.MIN_QUESTIONS) {
        return {
          decision: 'FINALIZE',
          next_level: 'C2',
          final_level: 'C2',
          confidence: 0.90,
          reasoning: 'Eccellente performance al livello massimo C2',
          question_types: ['comprensione', 'grammatica']
        };
      }
    }

    // Caso 4: Già al livello minimo con bassa accuratezza
    if (current_level === 'A1' && accuracy < CONFIG.LEVEL_DOWN_THRESHOLD) {
      if (questions_answered >= CONFIG.MIN_QUESTIONS) {
        return {
          decision: 'FINALIZE',
          next_level: 'A1',
          final_level: 'A1',
          confidence: 0.70,
          reasoning: 'Livello A1 confermato',
          question_types: ['comprensione', 'grammatica']
        };
      }
    }

    // Caso 5: Performance chiara per cambio livello (se abbastanza domande fatte)
    if (questions_answered >= CONFIG.BATCH_SIZE) {
      // Sale
      if (accuracy >= CONFIG.LEVEL_UP_THRESHOLD && current_level !== 'C2') {
        return {
          decision: 'LEVEL_UP',
          next_level: this.getNextLevel(current_level),
          final_level: null,
          confidence: 0.80,
          reasoning: `${Math.round(accuracy * 100)}% corretto - sale a ${this.getNextLevel(current_level)}`,
          question_types: ['comprensione', 'grammatica']
        };
      }

      // Scende
      if (accuracy < CONFIG.LEVEL_DOWN_THRESHOLD && current_level !== 'A1') {
        return {
          decision: 'LEVEL_DOWN',
          next_level: this.getPreviousLevel(current_level),
          final_level: null,
          confidence: 0.80,
          reasoning: `${Math.round(accuracy * 100)}% corretto - scende a ${this.getPreviousLevel(current_level)}`,
          question_types: ['comprensione', 'grammatica']
        };
      }
    }

    // Nessuna decisione rapida - serve AI
    return null;
  },

  /**
   * Trova il livello più frequente nella storia
   */
  getMostFrequentLevel(levelHistory) {
    const counts = {};
    levelHistory.forEach(level => {
      counts[level] = (counts[level] || 0) + 1;
    });

    let maxLevel = levelHistory[levelHistory.length - 1];
    let maxCount = 0;

    Object.entries(counts).forEach(([level, count]) => {
      if (count > maxCount) {
        maxCount = count;
        maxLevel = level;
      }
    });

    return maxLevel;
  },

  /**
   * Costruisce il prompt per l'AI
   */
  buildDecisionPrompt(testState) {
    return `Sei un sistema esperto di valutazione linguistica QCER per studenti di italiano L2.
Analizza le performance dello studente e decidi il prossimo passo del test adattivo.

STATO ATTUALE:
- Livello corrente: ${testState.current_level}
- Domande totali risposte: ${testState.questions_answered}
- Performance ultime 4 domande: ${Math.round(testState.recent_batch.accuracy * 100)}% (${testState.recent_batch.correct}/${testState.recent_batch.total})
- Tempo medio risposta: ${testState.recent_batch.avg_time_seconds}s

STORICO PERFORMANCE PER LIVELLO:
${JSON.stringify(testState.performance_by_level, null, 2)}

STORICO CAMBI LIVELLO:
${JSON.stringify(testState.level_history)}

OSCILLAZIONI RILEVATE: ${testState.oscillations}

LIMITI:
- Domande minime: ${testState.min_questions}
- Domande massime: ${testState.max_questions}
- Domande rimanenti: ${testState.questions_remaining}

REGOLE DECISIONALI:
1. Se accuratezza ≥75% → LEVEL_UP (se non già C2)
2. Se accuratezza 50-74% → STAY per confermare il livello
3. Se accuratezza <50% → LEVEL_DOWN (se non già A1)
4. Se lo studente oscilla tra 2 livelli ≥3 volte → FINALIZE sul livello più basso
5. Se ha risposto ≥${testState.min_questions} domande e il livello è stabile da 2+ batch → puoi suggerire FINALIZE
6. Considera anche il tempo: risposte veloci e corrette indicano padronanza, lente indicano incertezza

IMPORTANTE: Le domande NON vengono generate, ma selezionate dal database per il livello scelto.

Rispondi SOLO con JSON valido (senza markdown, senza \`\`\`):
{
  "decision": "LEVEL_UP|LEVEL_DOWN|STAY|FINALIZE",
  "next_level": "A1|A2|B1|B2|C1|C2",
  "confidence": 0.0-1.0,
  "reasoning": "breve spiegazione in italiano",
  "final_level": null,
  "question_types": ["comprensione", "grammatica"]
}

Se decision è FINALIZE, imposta final_level al livello determinato.`;
  },

  /**
   * Parsing risposta AI
   */
  parseAIDecision(responseContent, testState) {
    try {
      // Rimuovi eventuale markdown
      let cleanContent = responseContent.trim();
      if (cleanContent.startsWith('```')) {
        cleanContent = cleanContent.replace(/```json?\n?/g, '').replace(/```/g, '');
      }

      const decision = JSON.parse(cleanContent);

      // Valida decisione
      if (!['LEVEL_UP', 'LEVEL_DOWN', 'STAY', 'FINALIZE'].includes(decision.decision)) {
        throw new Error('Decisione non valida');
      }

      if (!CEFR_LEVELS.includes(decision.next_level)) {
        throw new Error('Livello non valido');
      }

      // Se FINALIZE, assicurati che final_level sia impostato
      if (decision.decision === 'FINALIZE' && !decision.final_level) {
        decision.final_level = decision.next_level;
      }

      return {
        decision: decision.decision,
        next_level: decision.next_level,
        final_level: decision.final_level || null,
        confidence: Math.min(1, Math.max(0, decision.confidence || 0.5)),
        reasoning: decision.reasoning || 'Decisione basata su analisi AI',
        question_types: decision.question_types || ['comprensione', 'grammatica']
      };

    } catch (error) {
      console.error('Errore parsing AI response:', error);
      return this.fallbackDecision(testState);
    }
  },

  /**
   * Decisione di fallback in caso di errore
   */
  fallbackDecision(testState) {
    const { current_level, recent_batch, questions_answered } = testState;
    const accuracy = recent_batch.accuracy;

    // Logica semplice basata su soglie
    let decision = 'STAY';
    let nextLevel = current_level;

    if (accuracy >= CONFIG.LEVEL_UP_THRESHOLD && current_level !== 'C2') {
      decision = 'LEVEL_UP';
      nextLevel = this.getNextLevel(current_level);
    } else if (accuracy < CONFIG.LEVEL_DOWN_THRESHOLD && current_level !== 'A1') {
      decision = 'LEVEL_DOWN';
      nextLevel = this.getPreviousLevel(current_level);
    } else if (questions_answered >= CONFIG.MIN_QUESTIONS) {
      decision = 'FINALIZE';
    }

    return {
      decision: decision,
      next_level: nextLevel,
      final_level: decision === 'FINALIZE' ? nextLevel : null,
      confidence: 0.60,
      reasoning: 'Decisione di fallback basata su soglie',
      question_types: ['comprensione', 'grammatica']
    };
  }
};

module.exports = adaptiveTestAI;
