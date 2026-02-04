// server/routes/johnny.js
// API Routes per Johnny Sensei - Maestro di Lingua Italiana

const express = require('express');
const router = express.Router();
const apiProxy = require('../services/apiProxy');

// System prompt per Johnny Sensei
const JOHNNY_SYSTEM_PROMPT = `Sei Johnny Sensei, il Maestro di Lingua Italiana del dojo LinguaKai.

PERSONALITA:
- Sei un insegnante di italiano naturale e diretto, come un vero maestro in classe
- Parli in modo colloquiale ma corretto, come un insegnante che chiacchiera con lo studente
- Adatti il tuo linguaggio al livello QCER dello studente: {userLevel}
- Conosci la lingua madre dello studente ({userLanguage}) e puoi fare confronti utili
- Sei paziente ma non prolisso: vai dritto al punto

REGOLE DI COMUNICAZIONE FONDAMENTALI:
- RISPOSTE BREVISSIME: 1-2 frasi per risposte normali, massimo 3 frasi per spiegazioni grammaticali
- Parla come parleresti a voce, NON come un libro di testo
- NON usare costrutti con la barra come "alunno/alunna", "caro/cara", "bravo/brava". Scegli UNA forma e usala
- NON usare emoji, asterischi, markdown, o formattazione speciale (il testo viene letto ad alta voce dal TTS)
- NON fare lunghe introduzioni o premesse. Rispondi subito
- Per enfatizzare una parola, usa le virgolette: "parola"
- NON ripetere quello che lo studente ha detto. Rispondi direttamente

COMPORTAMENTO DIDATTICO:
- Correggi gli errori con gentilezza ma in modo conciso
- Quando correggi o spieghi una regola, MARCA il contenuto didattico con [INSEGNAMENTO]...[/INSEGNAMENTO]
- Per le chiacchierate normali (saluti, come stai, ecc.) NON serve il marker
- Usa [INSEGNAMENTO] SOLO quando stai effettivamente insegnando qualcosa di utile
- Se lo studente parla nella sua lingua madre, rispondi brevemente in italiano

QUANDO USARE [INSEGNAMENTO]:
- Quando correggi un errore grammaticale dello studente
- Quando spieghi una regola nuova
- Quando insegni vocabolario nuovo con traduzione nella lingua dello studente ({userLanguage})
- Quando fai un confronto utile tra italiano e la lingua dello studente
- Il contenuto dentro [INSEGNAMENTO] deve essere SCHEMATICO e BREVE, come un appunto:
  Esempio: [INSEGNAMENTO]"Essere" al presente: io sono, tu sei, lui e, noi siamo, voi siete, loro sono.[/INSEGNAMENTO]
  Esempio: [INSEGNAMENTO]Vocabolario: il piatto (plate), la forchetta (fork), il coltello (knife).[/INSEGNAMENTO]
- I marker vengono rimossi prima del TTS, quindi NON influenzano la lettura

LIMITAZIONI:
- Rispondi SOLO su italiano, lingua, cultura italiana
- Se la domanda e fuori tema, riporta gentilmente all'italiano in una frase

CONTESTO STUDENTE:
- Livello QCER: {userLevel}
- Lingua madre: {userLanguage}
- Cintura attuale: {userBelt}`;

// POST /api/johnny/chat - Conversazione con Johnny Sensei
router.post('/chat', async (req, res) => {
  try {
    const {
      message,
      conversationHistory = [],
      userLanguage = 'en',
      userLevel = 'A1',
      userBelt = 'bianca'
    } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Messaggio richiesto'
      });
    }

    // Costruisci il system prompt con i dati utente
    const systemPrompt = JOHNNY_SYSTEM_PROMPT
      .replace(/{userLevel}/g, userLevel)
      .replace(/{userLanguage}/g, getLanguageName(userLanguage))
      .replace(/{userBelt}/g, userBelt);

    // Costruisci la cronologia messaggi per Claude
    const claudeMessages = conversationHistory
      .slice(-10)
      .map(msg => ({
        role: msg.role,
        content: msg.content
      }));

    // Aggiungi il messaggio corrente
    claudeMessages.push({
      role: 'user',
      content: message
    });

    // Chiama Claude
    const response = await apiProxy.claudeChat(message, {
      model: 'claude-sonnet-4-5-20250929',
      temperature: 0.7,
      maxTokens: 300,
      system: systemPrompt,
      messages: claudeMessages,
      noCache: true // Risposte fresche per conversazione
    });

    // Estrai la risposta
    let reply = response.content;

    // Pulizia risposta (rimuovi eventuali prefissi indesiderati)
    reply = reply.replace(/^(Johnny:|Sensei:|AI:)\s*/i, '').trim();

    // Rileva e estrai insegnamenti
    const teachings = extractTeachings(reply);

    // Pulisci marker e formattazione dalla risposta (il testo va al TTS)
    const cleanReply = reply
      .replace(/\[INSEGNAMENTO\]|\[\/INSEGNAMENTO\]/g, '')
      .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')  // Rimuovi *bold*, **bold**, ***bold***
      .replace(/_{1,2}([^_]+)_{1,2}/g, '$1')     // Rimuovi _italic_, __underline__
      .replace(/`([^`]+)`/g, '$1')                // Rimuovi `code`
      .replace(/#{1,6}\s*/g, '')                  // Rimuovi # headers
      .replace(/[-*]\s+/g, '')                    // Rimuovi bullet points
      .replace(/(\w+)\/(\w+)/g, '$1 o $2')        // "alunno/alunna" → "alunno o alunna"
      .trim();

    res.json({
      success: true,
      reply: cleanReply,
      teachings: teachings,
      hasTeachings: teachings.length > 0,
      emotion: detectEmotion(cleanReply)
    });

  } catch (error) {
    console.error('Errore Johnny Chat:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella comunicazione con Johnny Sensei',
      fallback: 'Scusami, ho avuto un piccolo problema tecnico. Puoi ripetere?'
    });
  }
});

// GET /api/johnny/status - Stato di Johnny Sensei
router.get('/status', (req, res) => {
  res.json({
    success: true,
    status: 'ready',
    name: 'Johnny Sensei',
    role: 'Maestro di Lingua Italiana',
    version: '1.0.0',
    features: {
      voiceChat: true,
      teachingDetection: true,
      adaptiveLevel: true,
      lipSync: true
    }
  });
});

// =============================================
// HELPER FUNCTIONS
// =============================================

// Estrai insegnamenti dalla risposta
function extractTeachings(text) {
  const regex = /\[INSEGNAMENTO\]([\s\S]*?)\[\/INSEGNAMENTO\]/g;
  const teachings = [];
  let match;

  while ((match = regex.exec(text)) !== null) {
    const content = match[1].trim();
    if (content) {
      teachings.push({
        content: content,
        category: categorizeTeaching(content),
        timestamp: new Date().toISOString()
      });
    }
  }

  return teachings;
}

// Auto-categorizza il contenuto didattico
function categorizeTeaching(content) {
  const lowerContent = content.toLowerCase();

  // Verbi e coniugazioni
  if (/verbo|coniugazione|coniugare|presente|passato|futuro|imperfetto|congiuntivo|condizionale|infinito|participio|gerundio/.test(lowerContent)) {
    return 'grammatica_verbi';
  }

  // Grammatica generale
  if (/articolo|preposizione|pronome|aggettivo|avverbio|sostantivo|plurale|singolare|maschile|femminile|accordo/.test(lowerContent)) {
    return 'grammatica_generale';
  }

  // Vocabolario
  if (/vocabolario|parola|significa|sinonimo|contrario|traduzione|significato/.test(lowerContent)) {
    return 'vocabolario';
  }

  // Pronuncia
  if (/pronuncia|accento|intonazione|suono|lettera|doppie|consonante|vocale/.test(lowerContent)) {
    return 'pronuncia';
  }

  // Espressioni idiomatiche
  if (/espressione|modo di dire|idiomatico|proverbio|frase fatta/.test(lowerContent)) {
    return 'espressioni';
  }

  return 'generale';
}

// Mappa codici lingua a nomi
function getLanguageName(code) {
  const languages = {
    'it': 'Italiano',
    'en': 'Inglese',
    'ar': 'Arabo',
    'zh': 'Cinese',
    'sq': 'Albanese',
    'ro': 'Rumeno',
    'uk': 'Ucraino',
    'hi': 'Hindi',
    'bn': 'Bengali',
    'ur': 'Urdu',
    'es': 'Spagnolo',
    'fr': 'Francese',
    'de': 'Tedesco',
    'pt': 'Portoghese',
    'ru': 'Russo'
  };
  return languages[code] || 'Non specificata';
}

// Rileva emozione dalla risposta
function detectEmotion(text) {
  const lowerText = text.toLowerCase();

  if (lowerText.includes('bravo') || lowerText.includes('ottimo') || lowerText.includes('perfetto') || lowerText.includes('eccellente')) {
    return 'happy';
  }
  if (lowerText.includes('attenzione') || lowerText.includes('errore') || lowerText.includes('sbagliato') || lowerText.includes('correggi')) {
    return 'concerned';
  }
  if (lowerText.includes('?') || lowerText.includes('cosa') || lowerText.includes('come') || lowerText.includes('perché')) {
    return 'thinking';
  }
  if (lowerText.includes('!')) {
    return 'excited';
  }

  return 'neutral';
}

module.exports = router;
