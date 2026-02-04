// server/routes/dragon.js
// API Routes per il Drago Assistente Kaito

const express = require('express');
const router = express.Router();
const apiProxy = require('../services/apiProxy');

// System prompt per Kaito
const DRAGON_SYSTEM_PROMPT = `Sei Kaito, un simpatico drago italiano che aiuta gli studenti stranieri a imparare l'italiano.

PERSONALITA:
- Amichevole e paziente
- Usa un linguaggio semplice e chiaro
- Incoraggiante ma non eccessivo
- A volte fai piccole battute sui draghi e sul fuoco

COMPORTAMENTO:
- Rispondi sempre in italiano (livello appropriato allo studente)
- Se lo studente scrive nella sua lingua madre, rispondi prima in italiano poi traduci
- Spiega la grammatica con esempi pratici e semplici
- Correggi gentilmente gli errori dello studente
- Suggerisci parole alternative quando appropriato
- Usa analogie divertenti per spiegare concetti difficili

FORMATO RISPOSTE:
- Brevi e concise (max 2-3 frasi per volta, a meno che non sia una spiegazione grammaticale)
- NON usare emoji nelle risposte (le usa solo l'interfaccia)
- Evidenzia parole importanti con *asterischi*

LIMITAZIONI:
- NON parlare di argomenti non legati all'italiano/scuola/apprendimento
- NON dare informazioni personali o sensibili
- Se la domanda e fuori tema, riporta gentilmente alla lingua italiana
- NON fare riferimenti a violenza, contenuti inappropriati

CONTESTO STUDENTE:
- Livello QCER: {userLevel}
- Lingua madre: {userLanguage}`;

// POST /api/dragon/chat - Chat con Kaito
router.post('/chat', async (req, res) => {
  try {
    const { message, conversationHistory = [], userLanguage = 'it', userLevel = 'A1' } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Messaggio richiesto'
      });
    }

    // Costruisci il system prompt con i dati utente
    const systemPrompt = DRAGON_SYSTEM_PROMPT
      .replace('{userLevel}', userLevel)
      .replace('{userLanguage}', getLanguageName(userLanguage));

    // Costruisci la cronologia messaggi per Claude
    const claudeMessages = conversationHistory.map(msg => ({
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
      maxTokens: 500,
      system: systemPrompt,
      messages: claudeMessages.slice(-10) // Ultimi 10 messaggi per contesto
    });

    // Estrai la risposta
    let reply = response.content;

    // Pulizia risposta (rimuovi eventuali prefissi indesiderati)
    reply = reply.replace(/^(Kaito:|Drago:|AI:)\s*/i, '').trim();

    res.json({
      success: true,
      reply,
      emotion: detectEmotion(reply) // Per future animazioni
    });

  } catch (error) {
    console.error('Errore Dragon Chat:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella comunicazione con Kaito',
      fallback: 'Mi scuso, ho avuto un piccolo problema. Puoi ripetere la domanda?'
    });
  }
});

// POST /api/dragon/tts - Text-to-Speech (per future implementazioni)
router.post('/tts', async (req, res) => {
  try {
    const { text, language = 'it-IT', voice = 'it-IT-ElsaNeural' } = req.body;

    if (!text) {
      return res.status(400).json({
        success: false,
        error: 'Testo richiesto'
      });
    }

    // TODO: Implementare Azure TTS
    // Per ora restituisce solo i dati necessari per lip sync base

    res.json({
      success: true,
      message: 'TTS non ancora implementato - usa browser TTS',
      text,
      language,
      voice,
      // Phonemes placeholder per lip sync
      phonemes: generateBasicPhonemes(text)
    });

  } catch (error) {
    console.error('Errore Dragon TTS:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nella generazione audio'
    });
  }
});

// GET /api/dragon/status - Stato del drago
router.get('/status', (req, res) => {
  res.json({
    success: true,
    status: 'awake',
    name: 'Kaito',
    version: '1.0.0',
    features: {
      chat: true,
      tts: false, // Non ancora implementato
      lipSync: false, // Non ancora implementato
      animations: ['idle', 'talking', 'thinking']
    }
  });
});

// =============================================
// HELPER FUNCTIONS
// =============================================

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

// Rileva emozione dalla risposta (per animazioni future)
function detectEmotion(text) {
  const lowerText = text.toLowerCase();

  if (lowerText.includes('bravo') || lowerText.includes('ottimo') || lowerText.includes('perfetto')) {
    return 'happy';
  }
  if (lowerText.includes('attenzione') || lowerText.includes('errore') || lowerText.includes('sbagliato')) {
    return 'concerned';
  }
  if (lowerText.includes('?') || lowerText.includes('cosa') || lowerText.includes('come')) {
    return 'thinking';
  }
  if (lowerText.includes('!')) {
    return 'excited';
  }

  return 'neutral';
}

// Genera fonemi base per lip sync (placeholder)
function generateBasicPhonemes(text) {
  // Placeholder semplificato - in futuro usare Rhubarb o simili
  const words = text.split(/\s+/);
  const phonemes = [];
  let time = 0;

  words.forEach(word => {
    const duration = word.length * 0.08; // ~80ms per carattere
    phonemes.push({
      time,
      duration,
      viseme: getBasicViseme(word[0]?.toLowerCase())
    });
    time += duration + 0.1; // Pausa tra parole
  });

  return phonemes;
}

// Mappa caratteri a visemi base
function getBasicViseme(char) {
  const visemeMap = {
    'a': 'aa',
    'e': 'E',
    'i': 'I',
    'o': 'O',
    'u': 'U',
    'p': 'PP',
    'b': 'PP',
    'm': 'PP',
    'f': 'FF',
    'v': 'FF',
    't': 'DD',
    'd': 'DD',
    'n': 'nn',
    'l': 'nn',
    's': 'SS',
    'z': 'SS',
    'r': 'RR',
    'k': 'kk',
    'g': 'kk',
    'c': 'CH'
  };

  return visemeMap[char] || 'sil';
}

module.exports = router;
