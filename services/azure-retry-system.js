// 🔄 Sistema Retry Automatici per Azure TTS - server/services/azure-retry-system.js

class AzureRetryManager {
  constructor() {
    this.maxRetries = 3;
    this.baseDelay = 1000; // 1 secondo
    this.maxDelay = 10000; // 10 secondi
    this.retryableErrors = [
      'ECONNRESET',
      'ENOTFOUND', 
      'ECONNREFUSED',
      'ETIMEDOUT',
      'EAI_AGAIN'
    ];
    this.retryableStatusCodes = [429, 500, 502, 503, 504];
  }

  // 🎯 Retry con backoff esponenziale
  async executeWithRetry(operation, context = '') {
    let lastError = null;
    
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        console.log(`🔄 [${context}] Tentativo ${attempt}/${this.maxRetries}`);
        
        const result = await operation();
        
        if (attempt > 1) {
          console.log(`✅ [${context}] Successo al tentativo ${attempt}`);
        }
        
        return result;
        
      } catch (error) {
        lastError = error;
        console.log(`❌ [${context}] Tentativo ${attempt} fallito:`, error.message);
        
        // Controlla se l'errore è "ritentabile"
        if (!this.isRetryableError(error)) {
          console.log(`🚫 [${context}] Errore non ritentabile, interrompo`);
          throw error;
        }
        
        // Se è l'ultimo tentativo, lancia l'errore
        if (attempt === this.maxRetries) {
          console.log(`🔴 [${context}] Tutti i tentativi falliti`);
          throw error;
        }
        
        // Calcola delay per il prossimo tentativo
        const delay = this.calculateDelay(attempt);
        console.log(`⏰ [${context}] Attendo ${delay}ms prima del prossimo tentativo...`);
        
        await this.sleep(delay);
      }
    }
    
    throw lastError;
  }

  // 🔍 Verifica se l'errore è ritentabile
  isRetryableError(error) {
    // Errori di rete
    if (error.code && this.retryableErrors.includes(error.code)) {
      return true;
    }
    
    // Status HTTP
    if (error.response && this.retryableStatusCodes.includes(error.response.status)) {
      return true;
    }
    
    // Timeout
    if (error.message && error.message.toLowerCase().includes('timeout')) {
      return true;
    }
    
    // Rate limiting Azure
    if (error.message && error.message.includes('429')) {
      return true;
    }
    
    return false;
  }

  // ⏰ Calcola delay con backoff esponenziale + jitter
  calculateDelay(attempt) {
    const exponentialDelay = Math.min(
      this.baseDelay * Math.pow(2, attempt - 1),
      this.maxDelay
    );
    
    // Aggiungi jitter per evitare thundering herd
    const jitter = Math.random() * 0.1 * exponentialDelay;
    
    return Math.floor(exponentialDelay + jitter);
  }

  // 💤 Sleep utility
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// 🔧 Versione migliorata del tuo endpoint con retry
function createImprovedSenseiEndpoint(openai, AZURE_SPEECH_KEY, AZURE_SPEECH_REGION) {
  const retryManager = new AzureRetryManager();

  return async (req, res) => {
    console.log('🥋 SENSEI LAWRENCE CONVERSATION!', new Date().toISOString());
    
    const { userInput } = req.body;

    if (!userInput) {
      return res.status(400).json({ error: 'Input utente richiesto' });
    }

    try {
      // 🤖 Genera risposta con OpenAI (con retry)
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

      // 🗣️ GENERA AUDIO CON AZURE TTS (con retry)
      try {
        if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
          throw new Error('Azure Speech non configurato');
        }

        // Token di accesso Azure (con retry)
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
              const error = new Error(`Azure Token Error: ${tokenResponse.status}`);
              error.response = { status: tokenResponse.status };
              throw error;
            }

            return await tokenResponse.text();
          },
          'Azure Token'
        );

        console.log('✅ Token Azure ottenuto con retry');

        // SSML ottimizzato (usa Brian come hai scelto)
        const ssml = `
          <speak version='1.0' xml:lang='it-IT'>
            <voice xml:lang='it-IT' xml:gender='Male' name='en-US-BrianMultilingualNeural'>
              <prosody rate="1.0" pitch="-2st" volume="0%">
                <emphasis level="strong">
                  ${aiResponse.replace(/🥋|🏯|⭐|💪|🔥/g, '')}
                </emphasis>
              </prosody>
            </voice>
          </speak>
        `;

        // Sintesi vocale (con retry)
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
              const error = new Error(`Azure TTS Error: ${ttsResponse.status}`);
              error.response = { status: ttsResponse.status };
              throw error;
            }

            return await ttsResponse.arrayBuffer();
          },
          'Azure TTS'
        );

        const audioBase64 = Buffer.from(audioBuffer).toString('base64');
        console.log('🔊 Audio generato con successo (con retry system)');

        res.json({
          success: true,
          aiResponse: aiResponse,
          audioData: audioBase64,
          audioFormat: 'mp3',
          hasAudio: true,
          visemes: [],
          timestamp: new Date().toISOString(),
          retrySystemActive: true
        });

      } catch (audioError) {
        console.log('⚠️ TTS fallback dopo retry - solo testo:', audioError.message);
        
        // Fallback senza audio anche dopo retry
        res.json({
          success: true,
          aiResponse: aiResponse,
          audioData: null,
          audioFormat: null,
          hasAudio: false,
          visemes: [],
          timestamp: new Date().toISOString(),
          audioError: audioError.message,
          retrySystemActive: true
        });
      }

    } catch (error) {
      console.error('❌ Errore definitivo dopo retry:', error);
      
      // Fallback response se tutto fallisce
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
        visemes: [],
        error: error.message,
        timestamp: new Date().toISOString(),
        retrySystemActive: true
      });
    }
  };
}

module.exports = {
  AzureRetryManager,
};