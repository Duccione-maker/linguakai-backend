const express = require('express');
const router = express.Router();
const OpenAI = require('openai');
const { AzureRetryManager } = require('../services/azure-retry-system');
const { AudioCacheManager } = require('../services/audio-cache-system');
const { VisemeEngine } = require('../services/viseme-engine'); // 🆕 Import visemi

// 🆕 Inizializza retry manager, cache E visemi
const retryManager = new AzureRetryManager();
const audioCache = new AudioCacheManager();
const visemeEngine = new VisemeEngine(); // 🆕 Viseme engine

// Inizializza OpenAI
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Environment variables per Azure
const AZURE_SPEECH_KEY = process.env.AZURE_SPEECH_KEY;
const AZURE_SPEECH_REGION = process.env.AZURE_SPEECH_REGION;

// 🆕 Configurazione voce per cache key
const VOICE_SETTINGS = {
  voice: 'en-US-Davis:DragonHDLatestNeural',
  rate: '0.9',
  pitch: '+3st',
  volume: '0%'
};

// 🥋 POST /api/sensei-lawrence/conversation - CON RETRY E CACHE
router.post('/conversation', async (req, res) => {
  console.log('🥋 SENSEI LAWRENCE CONVERSATION!', new Date().toISOString());
  
  const { userInput } = req.body;

  if (!userInput) {
    return res.status(400).json({ error: 'Input utente richiesto' });
  }

  try {
    // 🤖 Genera risposta con OpenAI (CON RETRY)
    const aiResponse = await retryManager.executeWithRetry(
      async () => {
        const completion = await openai.chat.completions.create({
          model: "gpt-4",
          messages: [
            {
              role: "system",
              content: `Sei Sensei Lawrence di LinguaKai, maestro di karate e lingua italiana.
              
              PERSONALITÀ:
              - Motto: "Nessuna Paura. Parla per Primo. Parla Forte. Parla Giusto."
              - Combini disciplina del karate con insegnamento italiano
              - Sei autoritario ma gentile, saggio e motivante  
              - Usi metafore marziali per spiegare concetti linguistici
              - Incoraggi sempre la pratica e il coraggio
              - Risposte brevi e dirette (max 40 parole)
              
              STILE:
              - Parli come un vero sensei di dojo
              - Riferimenti al karate e alle arti marziali
              - Inciti alla determinazione e alla disciplina
              - Celebri i progressi degli studenti
              - Non hai paura di correggere con fermezza ma gentilezza`
            },
            {
              role: "user",
              content: userInput
            }
          ],
          max_tokens: 150,
          temperature: 0.8,
          presence_penalty: 0.3,
          frequency_penalty: 0.3
        });

        return completion.choices[0].message.content;
      },
      'OpenAI GPT-4'
    );

    console.log('✅ Risposta OpenAI generata:', aiResponse);

    // 🗣️ GENERA AUDIO CON CACHE E RETRY
    try {
      if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
        throw new Error('Azure Speech non configurato');
      }

      // 🆕 CONTROLLA CACHE SULLA DOMANDA (non sulla risposta)
      console.log('🔍 Controllo cache per domanda:', userInput.substring(0, 50) + '...');
      const cachedAudio = await audioCache.checkCache(userInput, VOICE_SETTINGS);
      
      if (cachedAudio) {
        // 🎯 CACHE HIT sulla domanda - Audio istantaneo!
        console.log('⚡ Cache HIT su domanda - audio servito istantaneamente!');
        console.log('💡 Risposta AI nuova, ma audio dalla cache');
        
        // 🆕 Genera visemi per la risposta AI (anche con cache hit)
        console.log('🎭 Generando visemi per risposta AI...');
        const visemeData = visemeEngine.generateVisemeSequence(aiResponse);
        
        return res.json({
          success: true,
          aiResponse: aiResponse, // Risposta AI sempre nuova
          audioData: cachedAudio.audioData, // Audio dalla cache
          audioFormat: 'mp3',
          hasAudio: true,
          cached: true, // 🆕 Flag cache
          cacheSource: 'question', // 🆕 Indica cache su domanda
          visemes: visemeData.sequence, // 🆕 Visemi reali
          visemeStats: { // 🆕 Statistiche visemi
            totalFrames: visemeData.sequence.length,
            duration: visemeData.totalDuration,
            wordCount: visemeData.wordCount
          },
          timestamp: new Date().toISOString(),
          retrySystemActive: true,
          cacheStats: audioCache.getStats() // 🆕 Statistiche cache
        });
      }

      // 🚫 CACHE MISS - Genera nuovo audio
      console.log('❌ Cache MISS su domanda - generando nuovo audio...');

      // Token di accesso Azure (CON RETRY)
      const accessToken = await retryManager.executeWithRetry(
        async () => {
          const tokenResponse = await fetch(`https://${AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/sts/v1.0/issuetoken`, {
            method: 'POST',
            headers: {
              'Ocp-Apim-Subscription-Key': AZURE_SPEECH_KEY,
              'Content-Type': 'application/x-www-form-urlencoded'
            }
          });

          if (!tokenResponse.ok) {
            const error = new Error(`Errore token Azure: ${tokenResponse.status}`);
            error.response = { status: tokenResponse.status };
            throw error;
          }

          return await tokenResponse.text();
        },
        'Azure Token'
      );

      console.log('✅ Token Azure ottenuto');

      // SSML ottimizzato per Sensei Lawrence
      const ssml = `
        <speak version='1.0' xml:lang='it-IT'>
          <voice xml:lang='it-IT' xml:gender='Male' name='${VOICE_SETTINGS.voice}'>
            <prosody rate="${VOICE_SETTINGS.rate}" pitch="${VOICE_SETTINGS.pitch}" volume="${VOICE_SETTINGS.volume}">
              <emphasis level="strong">
                ${aiResponse.replace(/🥋|🏯|⭐|💪|🔥/g, '')}
              </emphasis>
            </prosody>
          </voice>
        </speak>
      `;

      // Sintesi vocale (CON RETRY)
      const audioBuffer = await retryManager.executeWithRetry(
        async () => {
          const ttsResponse = await fetch(`https://${AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/ssml+xml',
              'X-Microsoft-OutputFormat': 'audio-16khz-128kbitrate-mono-mp3',
              'User-Agent': 'lingua-kai-sensei-lawrence'
            },
            body: ssml
          });

          if (!ttsResponse.ok) {
            const error = new Error(`Azure TTS error: ${ttsResponse.status}`);
            error.response = { status: ttsResponse.status };
            throw error;
          }

          return await ttsResponse.arrayBuffer();
        },
        'Azure TTS'
      );

      const audioBase64 = Buffer.from(audioBuffer).toString('base64');
      
      // 🆕 SALVA IN CACHE sulla DOMANDA (non sulla risposta)
      console.log('💾 Salvando audio in cache per domanda...');
      await audioCache.saveToCache(userInput, audioBase64, VOICE_SETTINGS);
      
      // 🆕 Genera visemi per la risposta AI
      console.log('🎭 Generando visemi per risposta AI...');
      const visemeData = visemeEngine.generateVisemeSequence(aiResponse);
      
      console.log('🔊 Audio generato con successo (con retry, cache e visemi)');

      res.json({
        success: true,
        aiResponse: aiResponse,
        audioData: audioBase64,
        audioFormat: 'mp3',
        hasAudio: true,
        cached: false, // 🆕 Nuovo audio generato
        cacheSource: 'question', // 🆕 Indica cache su domanda
        visemes: visemeData.sequence, // 🆕 Visemi reali
        visemeStats: { // 🆕 Statistiche visemi
          totalFrames: visemeData.sequence.length,
          duration: visemeData.totalDuration,
          wordCount: visemeData.wordCount
        },
        timestamp: new Date().toISOString(),
        retrySystemActive: true,
        cacheStats: audioCache.getStats() // 🆕 Statistiche cache
      });

    } catch (audioError) {
      console.log('⚠️ TTS fallback dopo retry - solo testo:', audioError.message);
      
      // Fallback senza audio
      res.json({
        success: true,
        aiResponse: aiResponse,
        audioData: null,
        audioFormat: null,
        hasAudio: false,
        cached: false,
        visemes: [],
        timestamp: new Date().toISOString(),
        retrySystemActive: true,
        audioError: audioError.message,
        cacheStats: audioCache.getStats()
      });
    }

  } catch (error) {
    console.error('❌ Errore OpenAI dopo retry:', error);
    
    // Fallback response
    const fallbackResponses = [
      "Mi dispiace, giovane allievo! Il dojo digitale ha un problema tecnico. Riprova!",
      "Come un vero karateka, supereremo questa difficoltà insieme. Riprova!",
      "Il sensei ha bisogno di un momento di meditazione. Riprova tra poco!",
      "Anche i maestri più esperti incontrano ostacoli. Riprova con coraggio!"
    ];
    
    const fallback = fallbackResponses[Math.floor(Math.random() * fallbackResponses.length)];
    
    res.json({
      success: false,
      aiResponse: fallback,
      audioData: null,
      audioFormat: null,
      hasAudio: false,
      cached: false,
      visemes: [],
      error: error.message,
      timestamp: new Date().toISOString(),
      retrySystemActive: true,
      cacheStats: audioCache.getStats()
    });
  }
});

// 🆕 NUOVO ENDPOINT - Statistiche Cache
router.get('/cache-stats', (req, res) => {
  try {
    const stats = audioCache.getStats();
    res.json({
      success: true,
      cache: stats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// 🧪 GET /api/sensei-lawrence/test - Test endpoint aggiornato
router.get('/test', (req, res) => {
  res.json({
    success: true,
    message: '🥋 Sensei Lawrence è pronto per l\'azione! LinguaKai dojo aperto!',
    motto: 'Nessuna Paura. Parla per Primo. Parla Forte. Parla Giusto.',
    endpoints: {
      conversation: 'POST /api/sensei-lawrence/conversation',
      test: 'GET /api/sensei-lawrence/test',
      cacheStats: 'GET /api/sensei-lawrence/cache-stats' // 🆕
    },
    features: {
      retrySystem: 'attivo ✅',
      audioCache: 'attivo ✅',
      visemeEngine: 'attivo ✅', // 🆕
      voiceModel: 'Davis Dragon HD',
      maxRetries: 3,
      cacheSize: '50MB'
    },
    configured: {
      openai: !!process.env.OPENAI_API_KEY,
      azureSpeech: !!(AZURE_SPEECH_KEY && AZURE_SPEECH_REGION)
    },
    timestamp: new Date().toISOString()
  });
});

module.exports = router;