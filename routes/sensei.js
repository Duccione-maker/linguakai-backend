const express = require('express');
const router = express.Router();

// Per ChatGPT
const OpenAI = require('openai');
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Per Azure Speech
const sdk = require('microsoft-cognitiveservices-speech-sdk');

// 💬 Endpoint per Chat con ChatGPT - Sensei Takeshi
router.post('/chat', async (req, res) => {
  try {
    const { message, conversation, role } = req.body;

    console.log('🥋 Sensei Takeshi - Richiesta chat:', { message: message?.substring(0, 50) + '...', conversationLength: conversation?.length });

    // Costruisci i messaggi per OpenAI con personalità Sensei
    const messages = [
      {
        role: "system",
        content: role || `Sei Sensei Takeshi, un maestro di italiano esperto e paziente che insegna nel dojo digitale "Karate Linguistico". 
        
        PERSONALITÀ:
        - Parli sempre in italiano
        - Sei incoraggiante e motivante
        - Usi metafore del karate per spiegare concetti linguistici
        - Mantieni risposte brevi (massimo 2-3 frasi)
        - Sei entusiasta dell'apprendimento
        - Celebri i progressi degli studenti
        
        STILE:
        - Occasionalmente usi emoticon giapponesi 🥋 🏯
        - Riferimenti alle "cinture" linguistiche (A1=bianca, A2=gialla, B1=arancione, B2=verde, C1=blu, C2=marrone, madrelingua=nera)
        - Incoraggi la pratica costante come nell'arte marziale
        
        ESEMPI:
        - "Ottimo lavoro! La tua tecnica grammaticale migliora come un vero karateka! 🥋"
        - "Ricorda: nell'italiano come nel karate, la pratica costante porta alla maestria."
        - "Questa regola grammaticale è come una kata: ripetila finché non diventa naturale!"`
      }
    ];

    // Aggiungi la conversazione precedente (ultime 6 interazioni per memoria)
    if (conversation && conversation.length > 0) {
      const recentConversation = conversation.slice(-6);
      recentConversation.forEach(msg => {
        messages.push({
          role: msg.sender === 'user' ? 'user' : 'assistant',
          content: msg.text
        });
      });
    }

    // Aggiungi il messaggio corrente
    messages.push({
      role: "user",
      content: message
    });

    console.log('🤖 Chiamando OpenAI GPT-4...');

    // Chiamata a OpenAI
    const completion = await openai.chat.completions.create({
      model: "gpt-4",
      messages: messages,
      max_tokens: 200,
      temperature: 0.8, // Un po' più creativo per il Sensei
      presence_penalty: 0.3,
      frequency_penalty: 0.3
    });

    const response = completion.choices[0].message.content;

    console.log('✅ Risposta Sensei Takeshi:', response);

    res.json({
      success: true,
      response: response,
      message: response,
      sensei: 'takeshi',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore Sensei ChatGPT:', error);
    
    // Risposta fallback del Sensei
    const fallbackResponses = [
      "Mi dispiace, giovane allievo, sto avendo un momento di meditazione tecnica. Riprova tra poco! 🏯",
      "Come un vero maestro, a volte ho bisogno di silenzio per riflettere. Riprova, per favore!",
      "Il dojo digitale sta avendo qualche problema tecnico. La pazienza è una virtù del karateka! 🥋"
    ];
    
    const fallback = fallbackResponses[Math.floor(Math.random() * fallbackResponses.length)];
    
    res.status(500).json({
      success: false,
      error: 'Errore temporaneo del Sensei',
      response: fallback,
      message: fallback,
      sensei: 'takeshi',
      timestamp: new Date().toISOString()
    });
  }
});

// 🗣️ Endpoint per Azure Text-to-Speech - Voce Sensei
router.post('/speak', async (req, res) => {
  try {
    const { text, voice = 'it-IT-DiegoNeural', language = 'it-IT' } = req.body;

    console.log('🎤 Sensei Takeshi - Sintesi vocale:', { 
      text: text.substring(0, 50) + '...', 
      voice,
      length: text.length 
    });

    // Verifica configurazione Azure
    if (!process.env.AZURE_SPEECH_KEY || !process.env.AZURE_REGION) {
      throw new Error('Azure Speech non configurato correttamente');
    }

    // Configurazione Azure Speech
    const speechConfig = sdk.SpeechConfig.fromSubscription(
      process.env.AZURE_SPEECH_KEY,
      process.env.AZURE_REGION
    );

    speechConfig.speechSynthesisVoiceName = voice;
    speechConfig.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Audio16Khz128KBitRateMonoMp3;

    // Crea il sintetizzatore
    const synthesizer = new sdk.SpeechSynthesizer(speechConfig, null);

    // SSML ottimizzato per il Sensei (voce calma e saggia)
    const ssml = `
      <speak version='1.0' xml:lang='${language}'>
        <voice xml:lang='${language}' xml:gender='Male' name='${voice}'>
          <prosody rate="0.85" pitch="+1st" volume="+5%">
            <emphasis level="moderate">
              ${text.replace(/🥋|🏯|⭐|📚|💭/g, '')}
            </emphasis>
          </prosody>
        </voice>
      </speak>
    `;

    console.log('🎙️ Generando audio con Azure...');

    // Sintetizza l'audio
    synthesizer.speakSsmlAsync(
      ssml,
      (result) => {
        if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
          console.log('✅ Sintesi vocale Sensei completata');
          
          // Restituisci l'audio come buffer
          res.set({
            'Content-Type': 'audio/mpeg',
            'Content-Length': result.audioData.byteLength,
            'Cache-Control': 'no-cache'
          });
          res.send(Buffer.from(result.audioData));
        } else {
          console.error('❌ Errore sintesi vocale Sensei:', result.errorDetails);
          res.status(500).json({ 
            error: 'Errore nella sintesi vocale',
            details: result.errorDetails
          });
        }
        synthesizer.close();
      },
      (error) => {
        console.error('❌ Errore Azure Speech Sensei:', error);
        res.status(500).json({ 
          error: 'Errore nella connessione ad Azure',
          details: error.toString()
        });
        synthesizer.close();
      }
    );

  } catch (error) {
    console.error('❌ Errore generale Azure Speech Sensei:', error);
    res.status(500).json({
      success: false,
      error: 'Errore interno del server',
      details: error.message
    });
  }
});

// 🎭 Endpoint per TTS con Visemi (per MetaHuman lip sync)
router.post('/speak-with-visemes', async (req, res) => {
  try {
    const { text, voice = 'it-IT-DiegoNeural', language = 'it-IT' } = req.body;

    console.log('🎭 MetaHuman TTS + Visemi:', {
      text: text?.substring(0, 50) + '...',
      voice,
      length: text?.length
    });

    if (!text?.trim()) {
      return res.status(400).json({ error: 'Testo richiesto' });
    }

    // Verifica configurazione Azure
    if (!process.env.AZURE_SPEECH_KEY || !process.env.AZURE_REGION) {
      throw new Error('Azure Speech non configurato');
    }

    // Configurazione Azure Speech
    const speechConfig = sdk.SpeechConfig.fromSubscription(
      process.env.AZURE_SPEECH_KEY,
      process.env.AZURE_REGION
    );

    speechConfig.speechSynthesisVoiceName = voice;
    speechConfig.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Audio16Khz128KBitRateMonoMp3;

    // Crea il sintetizzatore
    const synthesizer = new sdk.SpeechSynthesizer(speechConfig, null);

    // Array per catturare i visemi
    const visemes = [];

    // 🎯 VISEME RECEIVER - Cattura i visemi per lip sync
    synthesizer.visemeReceived = (s, e) => {
      visemes.push({
        visemeId: e.visemeId,           // ID viseme 0-21
        audioOffset: e.audioOffset / 10000, // Converti in millisecondi
        animation: e.animation          // Dati animazione (se disponibili)
      });
    };

    // SSML per il Sensei
    const ssml = `
      <speak version='1.0' xml:lang='${language}'>
        <voice xml:lang='${language}' xml:gender='Male' name='${voice}'>
          <prosody rate="0.9" pitch="+0st" volume="+5%">
            ${text.replace(/🥋|🏯|⭐|📚|💭|🔥|💪/g, '')}
          </prosody>
        </voice>
      </speak>
    `;

    console.log('🎙️ Generando audio + visemi con Azure...');

    // Sintetizza l'audio
    synthesizer.speakSsmlAsync(
      ssml,
      (result) => {
        if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
          console.log(`✅ TTS completato: ${visemes.length} visemi catturati`);

          // Converti audio in base64
          const audioBase64 = Buffer.from(result.audioData).toString('base64');

          // Calcola durata audio (approssimativa)
          const audioDurationMs = visemes.length > 0
            ? visemes[visemes.length - 1].audioOffset + 100
            : 0;

          res.json({
            success: true,
            audio: audioBase64,
            audioFormat: 'audio/mpeg',
            visemes: visemes,
            visemeCount: visemes.length,
            audioDurationMs: audioDurationMs,
            text: text,
            voice: voice,
            timestamp: new Date().toISOString()
          });
        } else {
          console.error('❌ Errore TTS + Visemi:', result.errorDetails);
          res.status(500).json({
            success: false,
            error: 'Errore nella sintesi vocale',
            details: result.errorDetails
          });
        }
        synthesizer.close();
      },
      (error) => {
        console.error('❌ Errore Azure Speech:', error);
        res.status(500).json({
          success: false,
          error: 'Errore connessione Azure',
          details: error.toString()
        });
        synthesizer.close();
      }
    );

  } catch (error) {
    console.error('❌ Errore generale TTS + Visemi:', error);
    res.status(500).json({
      success: false,
      error: 'Errore interno',
      details: error.message
    });
  }
});

// 🎯 Endpoint per azioni rapide del Sensei
router.post('/quick-action', async (req, res) => {
  try {
    const { action, userLevel = 'A1' } = req.body;

    const quickResponses = {
      greet: [
        "Benvenuto nel nostro dojo digitale! Sono Sensei Takeshi, il tuo maestro di italiano. 🥋",
        "Ciao, giovane allievo! Sono qui per guidarti nel tuo percorso linguistico come un vero sensei! 🏯",
        "Saluti! Iniziamo questo viaggio nell'italiano insieme, con disciplina e passione!"
      ],
      lesson: [
        "Che cosa vorresti apprendere oggi? Sono qui per insegnarti i segreti della lingua italiana! 📚",
        "Quale aspetto dell'italiano ti incuriosisce? Grammatica, vocabolario, o conversazione? 🤔",
        "Dimmi su cosa vuoi lavorare e ti guiderò come farebbe un vero maestro!"
      ],
      encourage: [
        "Ottimo lavoro! I tuoi progressi sono evidenti come la crescita di un karateka! ⭐",
        "Bravo! Stai dimostrando la dedizione di un vero studente dell'arte linguistica! 🥋",
        "Perfetto! Con questa costanza raggiungerai presto la cintura nera dell'italiano!"
      ],
      help: [
        "Sono qui per aiutarti! Dimmi pure i tuoi dubbi, nessuna domanda è troppo semplice. 💭",
        "Non esitare a chiedere! Un buon sensei risponde sempre alle domande degli allievi. 🤝",
        "Hai qualche difficoltà? Affrontiamola insieme, step by step!"
      ]
    };

    const responses = quickResponses[action] || quickResponses.greet;
    const response = responses[Math.floor(Math.random() * responses.length)];

    console.log(`🎯 Sensei Takeshi - Azione rapida: ${action} -> ${response.substring(0, 30)}...`);

    res.json({
      success: true,
      response: response,
      action: action,
      sensei: 'takeshi',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore azione rapida Sensei:', error);
    res.status(500).json({
      success: false,
      error: 'Errore nell\'azione rapida',
      response: "Mi dispiace, c'è stato un piccolo problema tecnico! 🥋"
    });
  }
});

// 🎭 Endpoint di test per verificare il funzionamento
router.get('/test', (req, res) => {
  res.json({
    success: true,
    message: 'Sensei Takeshi è pronto ad insegnare! 🥋🏯',
    endpoints: {
      chat: 'POST /api/sensei/chat',
      speak: 'POST /api/sensei/speak',
      speakWithVisemes: 'POST /api/sensei/speak-with-visemes (per MetaHuman)',
      quickAction: 'POST /api/sensei/quick-action'
    },
    configured: {
      openai: !!process.env.OPENAI_API_KEY,
      azureSpeech: !!process.env.AZURE_SPEECH_KEY && !!process.env.AZURE_REGION
    },
    timestamp: new Date().toISOString()
  });
});

module.exports = router;