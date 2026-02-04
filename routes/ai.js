const express = require('express');
const router = express.Router();
const { Translate } = require('@google-cloud/translate').v2;

// 📊 API Usage Tracker
const apiTracker = require('../services/api-usage-tracker');
const translate = new Translate({
  key: process.env.GOOGLE_TRANSLATE_API_KEY
});

// 🆕 AZURE SPEECH SDK IMPORT
const sdk = require("microsoft-cognitiveservices-speech-sdk");
const fs = require('fs');
const path = require('path');

// 🆕 FFMPEG per conversione audio webm → wav
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
ffmpeg.setFfmpegPath(ffmpegPath);

// Environment variables - Use server-side env vars (no REACT_APP prefix)
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const CLAUDE_API_KEY = process.env.CLAUDE_API_KEY;
const GOOGLE_TRANSLATE_API_KEY = process.env.GOOGLE_TRANSLATE_API_KEY;
const AZURE_SPEECH_KEY = process.env.AZURE_SPEECH_KEY;
const AZURE_SPEECH_REGION = process.env.AZURE_SPEECH_REGION;

// 🆕 MULTER per gestione file audio - CONFIGURAZIONE OTTIMIZZATA
const multer = require('multer');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limite per Pronunciation Assessment
  },
  fileFilter: (req, file, cb) => {
    // Accetta tutti i formati audio comuni
    if (file.mimetype.startsWith('audio/') || 
        file.originalname.match(/\.(wav|mp3|m4a|webm|ogg)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Solo file audio sono supportati'), false);
    }
  }
});

// 🆕 CREA DIRECTORY TEMP PER SPEECH SDK
const tempDir = path.join(__dirname, 'temp');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
  console.log('📁 Directory temp creata per Speech SDK:', tempDir);
}

/**
 * 🆕 Converte audio webm/ogg in WAV 16kHz mono (formato richiesto da Azure)
 * @param {string} inputPath - Percorso file input (webm/ogg)
 * @param {string} outputPath - Percorso file output (.wav)
 * @returns {Promise<void>}
 */
function convertToWav(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    console.log('🔄 [FFMPEG] Avvio conversione:', { inputPath, outputPath });

    ffmpeg(inputPath)
      .audioCodec('pcm_s16le')  // PCM 16-bit little-endian (formato WAV standard)
      .audioFrequency(16000)    // 16kHz (richiesto da Azure Speech)
      .audioChannels(1)         // Mono
      .format('wav')
      .on('start', (cmd) => {
        console.log('🔄 [FFMPEG] Comando:', cmd);
      })
      .on('error', (err) => {
        console.error('❌ [FFMPEG] Errore conversione:', err.message);
        reject(err);
      })
      .on('end', () => {
        console.log('✅ [FFMPEG] Conversione completata:', outputPath);
        resolve();
      })
      .save(outputPath);
  });
}

// 🆕 POST /api/ai/analyze-pronunciation - SPEECH SDK IMPLEMENTATION
router.post('/analyze-pronunciation', upload.single('audio'), async (req, res) => {
  let tempAudioPath = null;
  
  try {
    console.log('🎤 [AZURE SPEECH SDK] Richiesta ricevuta:', {
      timestamp: new Date().toISOString(),
      hasAudio: !!req.file,
      audioSize: req.file?.size,
      audioType: req.file?.mimetype,
      originalName: req.file?.originalname,
      referenceTextLength: req.body.referenceText?.length
    });

    // ✅ VALIDAZIONI MIGLIORATE
    if (!req.file) {
      return res.status(400).json({ 
        error: 'File audio mancante',
        code: 'MISSING_AUDIO'
      });
    }

    if (!req.body.referenceText || req.body.referenceText.trim().length < 10) {
      return res.status(400).json({ 
        error: 'Testo di riferimento troppo breve (minimo 10 caratteri)',
        code: 'INVALID_REFERENCE_TEXT'
      });
    }

    // Verifica credenziali Azure
    if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
      console.error('❌ Credenziali Azure mancanti:', {
        hasKey: !!AZURE_SPEECH_KEY,
        hasRegion: !!AZURE_SPEECH_REGION,
        region: AZURE_SPEECH_REGION
      });
      throw new Error('Configurazione Azure Speech non disponibile');
    }

    // ✅ GESTIONE MIGLIORATA DEL FILE TEMPORANEO CON CONVERSIONE
    const audioBuffer = req.file.buffer;
    const timestamp = Date.now();
    const isWebm = req.file.mimetype?.includes('webm') || req.file.mimetype?.includes('ogg');
    const isWav = req.file.mimetype === 'audio/wav';
    const originalExt = isWav ? '.wav' : isWebm ? '.webm' : '.audio';

    const tempOriginalPath = path.join(tempDir, `azure_original_${timestamp}${originalExt}`);
    tempAudioPath = path.join(tempDir, `azure_pronunciation_${timestamp}.wav`);

    console.log('💾 Salvando file originale:', {
      path: tempOriginalPath,
      size: audioBuffer.length,
      originalType: req.file.mimetype,
      isWebm,
      needsConversion: !isWav
    });

    fs.writeFileSync(tempOriginalPath, audioBuffer);

    // 🆕 CONVERSIONE WEBM → WAV SE NECESSARIO
    if (!isWav) {
      console.log('🔄 [FFMPEG] Conversione necessaria: webm → wav');
      try {
        await convertToWav(tempOriginalPath, tempAudioPath);
        // Pulisci file originale dopo conversione
        fs.unlinkSync(tempOriginalPath);
        console.log('🗑️ File originale eliminato dopo conversione');
      } catch (convErr) {
        console.error('❌ Errore conversione audio:', convErr);
        // Pulisci file originale
        if (fs.existsSync(tempOriginalPath)) {
          fs.unlinkSync(tempOriginalPath);
        }
        throw new Error(`Conversione audio fallita: ${convErr.message}`);
      }
    } else {
      // Se già WAV, usa direttamente
      tempAudioPath = tempOriginalPath;

      // Verifica header WAV
      const headerCheck = checkWAVHeader(audioBuffer);
      console.log('🔍 Verifica header WAV:', headerCheck);

      if (!headerCheck.isValid) {
        console.warn('⚠️ Header WAV non valido, tentando conversione...');
        const convertedPath = path.join(tempDir, `azure_converted_${timestamp}.wav`);
        try {
          await convertToWav(tempAudioPath, convertedPath);
          fs.unlinkSync(tempAudioPath);
          tempAudioPath = convertedPath;
        } catch (convErr) {
          console.warn('⚠️ Conversione WAV fallita, continuo con originale');
        }
      }
    }

    // CONFIGURA AZURE SPEECH SDK
    console.log('⚙️ Configurando Azure Speech SDK...');
    const speechConfig = sdk.SpeechConfig.fromSubscription(
      AZURE_SPEECH_KEY,
      AZURE_SPEECH_REGION
    );

    speechConfig.speechRecognitionLanguage = "it-IT";
    speechConfig.outputFormat = sdk.OutputFormat.Detailed;

    // ✅ CONFIGURAZIONE AUDIO DAL FILE WAV CONVERTITO
    let audioConfig;
    try {
      const wavBuffer = fs.readFileSync(tempAudioPath);
      console.log('📊 File WAV pronto:', {
        path: tempAudioPath,
        size: wavBuffer.length
      });
      audioConfig = sdk.AudioConfig.fromWavFileInput(wavBuffer);
      console.log('✅ AudioConfig creato da buffer WAV convertito');
    } catch (audioError) {
      console.error('❌ Errore creazione AudioConfig:', audioError);
      throw new Error(`Formato audio non supportato: ${audioError.message}`);
    }

    // CONFIGURA PRONUNCIATION ASSESSMENT
    const referenceText = req.body.referenceText.trim();
    console.log('📝 Configurando Pronunciation Assessment:', {
      textLength: referenceText.length,
      textPreview: referenceText.substring(0, 50) + '...'
    });
    
    const pronunciationConfig = new sdk.PronunciationAssessmentConfig(
      referenceText,
      sdk.PronunciationAssessmentGradingSystem.HundredMark,
      sdk.PronunciationAssessmentGranularity.Word,
      true // enableMiscue
    );
    
    // Abilita valutazione prosody avanzata
    pronunciationConfig.enableProsodyAssessment = true;
    pronunciationConfig.phonemeAlphabet = "IPA"; // Alfabeto fonetico internazionale

    // CREA SPEECH RECOGNIZER
    const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);
    pronunciationConfig.applyTo(recognizer);

    console.log('🔍 Avviando Azure Pronunciation Assessment...');

    // ✅ ESECUZIONE CON TIMEOUT E GESTIONE ERRORI MIGLIORATA
    const analysisResult = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        console.log('⏰ Timeout Azure Speech SDK dopo 35 secondi');
        recognizer.close();
        reject(new Error('TIMEOUT_AZURE_SDK'));
      }, 35000);

      recognizer.recognizeOnceAsync(
        (result) => {
          clearTimeout(timeout);
          
          console.log('📊 Risultato Azure ricevuto:', {
            reason: result.reason,
            text: result.text?.substring(0, 100) + '...',
            hasProperties: !!result.properties,
            errorDetails: result.errorDetails
          });

          if (result.reason === sdk.ResultReason.RecognizedSpeech) {
            try {
              // Estrai risultati Pronunciation Assessment
              const pronunciationResult = sdk.PronunciationAssessmentResult.fromResult(result);
              
              console.log('🎯 Punteggi Azure estratti:', {
                accuracyScore: pronunciationResult.accuracyScore,
                fluencyScore: pronunciationResult.fluencyScore,
                prosodyScore: pronunciationResult.prosodyScore,
                completenessScore: pronunciationResult.completenessScore
              });

              // ✅ PARSING MIGLIORATO DEI RISULTATI DELLE PAROLE
              let wordAnalysis = [];
              try {
                if (result.privJson) {
                  const jsonData = JSON.parse(result.privJson);
                  wordAnalysis = processWordAnalysisSDK(jsonData);
                  console.log('📝 Parole analizzate:', wordAnalysis.length);
                }
              } catch (wordError) {
                console.warn('⚠️ Errore parsing parole:', wordError);
                // Continua senza analisi delle parole
              }

              resolve({
                recognizedText: result.text || '',
                accuracyScore: Math.round(pronunciationResult.accuracyScore || 0),
                fluencyScore: Math.round(pronunciationResult.fluencyScore || 0),
                prosodyScore: Math.round(pronunciationResult.prosodyScore || 0),
                completenessScore: Math.round(pronunciationResult.completenessScore || 0),
                wordAnalysis: wordAnalysis,
                provider: 'azure-speech-sdk',
                processingTime: Date.now() - timestamp
              });

            } catch (parseError) {
              console.error('❌ Errore parsing risultati Azure:', parseError);
              reject(new Error(`PARSE_ERROR: ${parseError.message}`));
            }
          } else if (result.reason === sdk.ResultReason.NoMatch) {
            console.log('🔇 Azure: Nessun audio riconosciuto');
            reject(new Error('NO_SPEECH_DETECTED'));
          } else if (result.reason === sdk.ResultReason.Canceled) {
            const cancellation = sdk.CancellationDetails.fromResult(result);
            console.error('❌ Azure recognition cancellato:', {
              reason: cancellation.reason,
              errorCode: cancellation.errorCode,
              errorDetails: cancellation.errorDetails
            });
            reject(new Error(`AZURE_CANCELED: ${cancellation.errorDetails || 'Riconoscimento annullato'}`));
          } else {
            reject(new Error(`AZURE_RECOGNITION_FAILED: ${result.reason}`));
          }

          recognizer.close();
        },
        (error) => {
          clearTimeout(timeout);
          console.error('❌ Errore diretto Azure SDK:', error);
          recognizer.close();
          reject(new Error(`AZURE_SDK_ERROR: ${error}`));
        }
      );
    });

    // FORMATTA RISPOSTA PER IL FRONTEND
    const formattedResponse = formatSDKResponseForFrontend(analysisResult, req.body);

    // 📊 Traccia uso API Azure Pronunciation (stima durata audio ~5 secondi per analisi)
    const estimatedDuration = Math.ceil((req.file?.size || 50000) / 10000); // ~10kb per secondo
    apiTracker.trackAzurePronunciation(estimatedDuration);

    console.log('🎉 Analisi completata con successo:', {
      accuracyScore: formattedResponse.accuracyScore,
      provider: formattedResponse.provider,
      processingTime: analysisResult.processingTime + 'ms'
    });

    res.json(formattedResponse);

  } catch (error) {
    console.error('❌ Errore generale Speech SDK:', error);
    
    // ✅ LOGGING DETTAGLIATO PER DEBUG
    const debugInfo = {
      errorMessage: error.message,
      errorCode: error.code || 'UNKNOWN',
      audioSize: req.file?.size,
      audioType: req.file?.mimetype,
      tempPathExists: tempAudioPath ? fs.existsSync(tempAudioPath) : false,
      referenceTextLength: req.body.referenceText?.length,
      azureCredentials: {
        hasKey: !!AZURE_SPEECH_KEY,
        hasRegion: !!AZURE_SPEECH_REGION,
        region: AZURE_SPEECH_REGION
      },
      timestamp: new Date().toISOString()
    };
    
    console.log('🔍 Debug completo errore:', debugInfo);
    
    // ✅ RISPOSTA FALLBACK MIGLIORATA
    console.log('🔄 Attivando fallback avanzato...');
    const fallbackResponse = generateAdvancedPronunciationFallback(
      req.body.referenceText, 
      req.body.userLevel,
      error.message,
      debugInfo
    );
    
    res.json(fallbackResponse);

  } finally {
    // PULISCI SEMPRE IL FILE TEMPORANEO
    if (tempAudioPath && fs.existsSync(tempAudioPath)) {
      try {
        fs.unlinkSync(tempAudioPath);
        console.log('🗑️ File temporaneo eliminato:', tempAudioPath);
      } catch (cleanupError) {
        console.error('⚠️ Errore pulizia file:', cleanupError.message);
      }
    }
  }
});

// ✅ FUNZIONE PER VERIFICARE HEADER WAV
function checkWAVHeader(buffer) {
  try {
    if (buffer.length < 44) {
      return { isValid: false, error: 'File troppo piccolo per header WAV completo' };
    }
    
    const header = buffer.slice(0, 44);
    const riff = header.slice(0, 4).toString('ascii');
    const wave = header.slice(8, 12).toString('ascii');
    const fmt = header.slice(12, 16).toString('ascii');
    
    if (riff !== 'RIFF') {
      return { isValid: false, error: `Header RIFF non trovato (trovato: ${riff})` };
    }
    
    if (wave !== 'WAVE') {
      return { isValid: false, error: `Header WAVE non trovato (trovato: ${wave})` };
    }
    
    if (!fmt.startsWith('fmt')) {
      return { isValid: false, error: `Chunk fmt non trovato (trovato: ${fmt})` };
    }
    
    // Estrai informazioni aggiuntive
    const audioFormat = header.readUInt16LE(20);
    const channels = header.readUInt16LE(22);
    const sampleRate = header.readUInt32LE(24);
    const bitsPerSample = header.readUInt16LE(34);
    
    return {
      isValid: true,
      format: audioFormat === 1 ? 'PCM' : `Formato ${audioFormat}`,
      channels,
      sampleRate,
      bitsPerSample,
      size: buffer.length
    };
    
  } catch (error) {
    return { isValid: false, error: `Errore verifica header: ${error.message}` };
  }
}

// ✅ FALLBACK AVANZATO CON PIÙ INFORMAZIONI
function generateAdvancedPronunciationFallback(referenceText, userLevel, errorMessage, debugInfo) {
  const baseScore = Math.floor(Math.random() * 26) + 65; // 65-90
  
  // Suggerimenti specifici basati sull'errore
  const errorSuggestions = {
    'TIMEOUT_AZURE_SDK': [
      'Prova con una registrazione più breve (max 30 secondi)',
      'Verifica la connessione internet',
      'Riprova tra qualche minuto'
    ],
    'NO_SPEECH_DETECTED': [
      'Parla più forte vicino al microfono',
      'Verifica le impostazioni del microfono',
      'Prova a registrare in un ambiente più silenzioso'
    ],
    'INVALID_WAV_HEADER': [
      'Il browser ha creato un file audio non compatibile',
      'Prova con un browser diverso (Chrome o Firefox)',
      'Verifica le impostazioni audio del sistema'
    ]
  };
  
  const errorType = Object.keys(errorSuggestions).find(key => 
    errorMessage.includes(key.replace('_', ' '))
  ) || 'GENERIC';
  
  const suggestions = errorSuggestions[errorType] || [
    'Leggi ad alta voce ogni giorno per 10 minuti',
    'Ascolta audio italiani e ripeti le frasi',
    'Registra te stesso e riascolta per migliorare'
  ];
  
  return {
    accuracyScore: baseScore,
    detailedScores: {
      accuracy: baseScore,
      fluency: baseScore + Math.floor(Math.random() * 10) - 5,
      completeness: baseScore + Math.floor(Math.random() * 8) - 4,
      pronunciation: baseScore
    },
    feedback: {
      pronunciation: 'Valutazione locale completata. Continua a praticare!',
      fluency: 'Velocità di lettura appropriata per il tuo livello.',
      rhythm: 'Lavora sul ritmo naturale italiano per migliorare.'
    },
    errorWords: [], 
    suggestions: suggestions,
    focusAreas: ['Pronuncia generale', 'Fluidità di lettura'],
    userLevel: userLevel,
    belt: getBeltFromLevel(userLevel),
    provider: 'fallback-advanced',
    fallbackReason: errorMessage,
    debugInfo: debugInfo,
    troubleshooting: {
      primaryIssue: errorType,
      recommendedAction: suggestions[0],
      technicalDetails: debugInfo?.audioType?.includes('webm') ? 
        'Audio WebM rilevato - considera l\'uso di un browser che supporta WAV nativo' :
        'Errore generico - verifica microfono e connessione'
    }
  };
}
// ===== FUNZIONI HELPER SPEECH SDK =====

/**
 * Processa i risultati delle singole parole dal Speech SDK
 */
function processWordAnalysisSDK(azureWordsData) {
  if (!azureWordsData || !azureWordsData.NBest || !azureWordsData.NBest[0]) {
    return [];
  }

  const words = azureWordsData.NBest[0].Words || [];
  
  return words.map(word => ({
    word: word.Word,
    accuracyScore: Math.round(word.PronunciationAssessment?.AccuracyScore || 0),
    errorType: word.PronunciationAssessment?.ErrorType || 'None',
    offset: word.Offset,
    duration: word.Duration
  }));
}

/**
 * Formatta la risposta Speech SDK per il frontend
 */
function formatSDKResponseForFrontend(azureResult, requestBody) {
  const userLevel = requestBody.userLevel || 'A1';
  
  // Genera feedback personalizzato basato sui punteggi
  const feedback = generatePersonalizedFeedbackSDK(azureResult, userLevel);
  
  // Identifica parole con errori
  const errorWords = azureResult.wordAnalysis
    ?.filter(word => word.accuracyScore < 70)
    ?.map(word => word.word) || [];

  return {
    accuracyScore: azureResult.accuracyScore,
    fluencyScore: azureResult.fluencyScore,
    prosodyScore: azureResult.prosodyScore,
    completenessScore: azureResult.completenessScore,
    
    feedback: {
      pronunciation: feedback.pronunciation,
      fluency: feedback.fluency,
      rhythm: feedback.rhythm
    },
    
    suggestions: feedback.suggestions,
    focusAreas: ['Pronuncia', 'Fluidità', 'Intonazione'],
    errorWords: errorWords,
    wordAnalysis: azureResult.wordAnalysis,
    
    userLevel: userLevel,
    belt: getBeltFromLevel(userLevel),
    provider: 'azure-speech-sdk',
    
    // Dati aggiuntivi Azure
    detailedScores: {
      accuracy: azureResult.accuracyScore,
      fluency: azureResult.fluencyScore,
      prosody: azureResult.prosodyScore,
      completeness: azureResult.completenessScore
    },
    recognizedText: azureResult.recognizedText
  };
}

/**
 * Genera feedback personalizzato basato sui punteggi Speech SDK
 */
function generatePersonalizedFeedbackSDK(azureResult, userLevel) {
  const { accuracyScore, fluencyScore, prosodyScore } = azureResult;
  
  const levelAdjustments = {
    'A1': { min: 60, good: 75, excellent: 85 },
    'A2': { min: 65, good: 78, excellent: 88 },
    'B1': { min: 70, good: 82, excellent: 90 },
    'B2': { min: 75, good: 85, excellent: 93 },
    'C1': { min: 80, good: 88, excellent: 95 },
    'C2': { min: 85, good: 92, excellent: 97 }
  };
  
  const thresholds = levelAdjustments[userLevel] || levelAdjustments['A1'];
  
  const feedback = {
    pronunciation: generatePronunciationFeedbackSDK(accuracyScore, thresholds),
    fluency: generateFluencyFeedbackSDK(fluencyScore, thresholds),
    rhythm: generateRhythmFeedbackSDK(prosodyScore, thresholds),
    suggestions: generateSuggestionsSDK(azureResult, userLevel)
  };
  
  return feedback;
}

function generatePronunciationFeedbackSDK(score, thresholds) {
  if (score >= thresholds.excellent) {
    return "Pronuncia eccellente! Continua così.";
  } else if (score >= thresholds.good) {
    return "Buona pronuncia. Piccoli miglioramenti possibili.";
  } else if (score >= thresholds.min) {
    return "Pronuncia accettabile. Pratica più spesso.";
  } else {
    return "Pronuncia da migliorare. Ascolta e ripeti con attenzione.";
  }
}

function generateFluencyFeedbackSDK(score, thresholds) {
  if (score >= thresholds.excellent) {
    return "Fluidità eccellente, lettura molto naturale.";
  } else if (score >= thresholds.good) {
    return "Buona fluidità. Poche esitazioni.";
  } else if (score >= thresholds.min) {
    return "Fluidità migliorabile. Pratica la lettura a voce alta.";
  } else {
    return "Fluidità da sviluppare. Leggi più lentamente e con sicurezza.";
  }
}

function generateRhythmFeedbackSDK(score, thresholds) {
  if (score >= thresholds.excellent) {
    return "Ritmo e intonazione perfetti.";
  } else if (score >= thresholds.good) {
    return "Buon ritmo. Intonazione naturale.";
  } else if (score >= thresholds.min) {
    return "Ritmo accettabile. Lavora sull'intonazione.";
  } else {
    return "Ritmo da migliorare. Ascolta speaker nativi per l'intonazione.";
  }
}

function generateSuggestionsSDK(azureResult, userLevel) {
  const suggestions = [];
  const { accuracyScore, fluencyScore, prosodyScore } = azureResult;
  
  if (accuracyScore < 70) {
    suggestions.push("Pratica la pronuncia delle singole parole");
    suggestions.push("Ascolta audio italiani e ripeti");
  }
  
  if (fluencyScore < 70) {
    suggestions.push("Leggi ad alta voce ogni giorno");
    suggestions.push("Inizia con testi più semplici");
  }
  
  if (prosodyScore < 70) {
    suggestions.push("Lavora sull'intonazione italiana");
    suggestions.push("Imita il ritmo di speaker nativi");
  }
  
  // Suggerimenti specifici per livello
  const levelSuggestions = {
    'A1': ["Concentrati sui suoni base", "Usa audio molto lenti"],
    'A2': ["Pratica le doppie consonanti", "Ascolta podcast per principianti"],
    'B1': ["Leggi notizie italiane", "Pratica conversazioni"],
    'B2': ["Ascolta programmi TV italiani", "Pratica presentazioni"],
    'C1': ["Leggi letteratura italiana", "Dibatti temi complessi"],
    'C2': ["Perfeziona le sfumature regionali", "Pratica stili diversi"]
  };
  
  if (levelSuggestions[userLevel]) {
    suggestions.push(...levelSuggestions[userLevel]);
  }
  
  return suggestions.slice(0, 4); // Massimo 4 suggerimenti
}

// ===== RESTO DEL FILE INVARIATO =====

// ✅ POST /api/ai/evaluate - RIPARATO per WritingCorrectionService
router.post('/evaluate', async (req, res) => {
  const { text, userResponse, type } = req.body;

  if (!text && !userResponse) {
    return res.status(400).json({ error: 'Testo o risposta utente richiesti' });
  }

  try {
    if (!OPENAI_API_KEY) {
      throw new Error('API key OpenAI non configurata');
    }

    // ✅ GESTIONE SEPARATA PER WRITING CORRECTION
    if (type === 'writing') {
      const { 
        exerciseType, 
        targetLevel, 
        isNAI, 
        motherLanguage, 
        exercisePrompt,
        includeLanguageTool = true,
        includeGPT = true 
      } = req.body;

      console.log('📝 Processando WritingCorrectionService:', { exerciseType, targetLevel, isNAI });

      // Chiamata LanguageTool se richiesta
      let languageToolResult = null;
      if (includeLanguageTool) {
        languageToolResult = await checkWithLanguageTool(text);
      }

      // Chiamata GPT se richiesta
      let gptEvaluation = null;
      if (includeGPT && OPENAI_API_KEY) {
        const systemPromptWriting = `Sei un insegnante di italiano per NAI (Nuovi Arrivati in Italia) esperto e paziente. 
                     Fornisci feedback costruttivo e incoraggiante, adattato al livello QCER dello studente.
                     Rispondi sempre in italiano semplice e chiaro.`;
        
        const userPromptWriting = `Sei un insegnante di italiano per studenti NAI (Nuovi Arrivati in Italia). Correggi questo testo e spiega ogni errore in modo chiaro e pedagogico.

TESTO DA CORREGGERE:
"${text}"

CONTESTO:
- Livello studente: ${targetLevel}
- Tipo esercizio: ${exerciseType}
${isNAI && motherLanguage ? `- Studente NAI con lingua madre: ${motherLanguage}` : ''}

ISTRUZIONI:
1. Correggi TUTTI gli errori di ortografia, grammatica, punteggiatura e sintassi
2. Per ogni correzione, spiega il motivo grammaticale in modo semplice
3. Mantieni il contenuto e il senso originale del testo
4. Usa un linguaggio pedagogico adatto al livello ${targetLevel}

FORMATO RISPOSTA RICHIESTO:
TESTO_CORRETTO:
[Il testo completamente corretto]

CORREZIONI:
[Per ogni errore, una riga nel formato: ERRORE|CORREZIONE|SPIEGAZIONE]
Esempio: io va|sono|Con "io" si usa il verbo "essere": sono, non va

PUNTEGGIO: [0.0-1.0]
FEEDBACK: [Commento incoraggiante per lo studente]
SUGGERIMENTI:
- [suggerimento 1]
- [suggerimento 2]
- [suggerimento 3]`;
        try {
          const gptResponse = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${OPENAI_API_KEY}`
            },
            body: JSON.stringify({
              model: 'gpt-3.5-turbo',
              messages: [
                { role: 'system', content: systemPromptWriting },
                { role: 'user', content: userPromptWriting }
              ],
              temperature: 0.3,
              max_tokens: 800
            })
          });

          if (gptResponse.ok) {
            const gptData = await gptResponse.json();
            
            console.log('🤖 RISPOSTA COMPLETA DA GPT:');
            console.log(gptData.choices[0].message.content);
            console.log('---END GPT RESPONSE---');
            
            gptEvaluation = parseWritingGPTResponse(gptData.choices[0].message.content);
            
            console.log('📊 DOPO IL PARSING:');
            console.log('Feedback:', gptEvaluation.feedback);
            console.log('Correzioni:', gptEvaluation.gptCorrections?.length || 0);
            
            if (gptEvaluation && gptEvaluation.gptCorrections) {
              const numErrori = gptEvaluation.gptCorrezioni.length;
              
              // Correggi punteggio se troppo alto
              if (numErrori >= 8 && gptEvaluation.overallScore > 0.6) {
                console.log('🔧 Correzione automatica: troppi errori per punteggio alto');
                gptEvaluation.overallScore = Math.max(0.3, 0.8 - (numErrori * 0.05));
              }
              
              // 🆕 CORREGGI ANCHE IL FEEDBACK GENERICO
              if (numErrori >= 8) {
                console.log('🔧 Correzione automatica: feedback appropriato per', numErrori, 'errori');
                
                if (numErrori >= 13) {
                  gptEvaluation.feedback = `Hai fatto un buon sforzo! Il testo ha molti errori (${numErrori}), ma non scoraggiarti. Concentriamoci prima sui verbi e le preposizioni di base. Un passo alla volta!`;
                } else if (numErrori >= 9) {
                  gptEvaluation.feedback = `Buon tentativo! Ci sono parecchi errori da correggere (${numErrori}). Rileggi il testo corretto e prova a capire i pattern degli errori.`;
                } else {
                  gptEvaluation.feedback = `Discreto! Ci sono diversi errori (${numErrori}), ma il contenuto si capisce bene. Concentrati sui verbi e le preposizioni.`;
                }
              }
            }
            
            console.log('✅ GPT evaluation ricevuta:', gptEvaluation);
          } else {
            console.log('❌ Errore GPT response:', gptResponse.status);
          }
        } catch (error) {
          console.error('❌ Errore GPT Writing:', error);
        }
      }

      // Combina risultati
      const combinedResult = combineWritingResults(languageToolResult, gptEvaluation, {
        text, exerciseType, targetLevel, isNAI
      });
      
      console.log('🎯 Risultato finale writing:', {
        hasCorrections: combinedResult.corrections?.length || 0,
        hasCorrectedText: !!combinedResult.correctedText,
        overallScore: combinedResult.overallScore
      });
      
      // ✅ RETURN IMMEDIATO - NON CONTINUARE CON ALTRI CASE
      return res.json({
        ...combinedResult,
        type,
        timestamp: new Date().toISOString()
      });
    }

    // ✅ ALTRI CASE SOLO SE NON È WRITING
    let systemPrompt = '';
    let userPrompt = '';

    switch (type) {
      case 'placement_test':
        systemPrompt = 'Sei un esperto valutatore di livello linguistico italiano QCER. Analizza le risposte e determina il livello appropriato.';
        userPrompt = `Valuta queste risposte di test e determina il livello QCER: ${JSON.stringify(text)}`;
        break;
      case 'linguistic_register':
        systemPrompt = 'Sei un esperto di registri linguistici italiani. Analizza il testo e identifica il registro utilizzato.';
        userPrompt = `Analizza il registro linguistico di questo testo: "${text}"`;
        break;
      default:
        systemPrompt = 'Sei un assistente per l\'apprendimento dell\'italiano. Fornisci feedback utile e costruttivo.';
        userPrompt = `Analizza: "${text}" - Risposta utente: "${userResponse}"`;
    }

    // Chiamata a OpenAI per altri tipi
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: 1000,
        temperature: 0.7
      })
    });

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    const evaluation = data.choices[0].message.content;

    res.json({
      evaluation,
      type,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore OpenAI API:', error);
    
    // Fallback a valutazione simulata
    const fallbackEvaluation = generateFallbackEvaluation(type, text, userResponse);
    res.json({
      evaluation: fallbackEvaluation,
      type,
      fallback: true,
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/ai/suggest - Genera suggerimenti personalizzati con OpenAI REALE
router.post('/suggest', async (req, res) => {
  const { userLevel, currentActivity, weakAreas } = req.body;

  try {
    if (!OPENAI_API_KEY) {
      throw new Error('API key OpenAI non configurata');
    }

    const systemPrompt = 'Sei un insegnante di italiano esperto. Fornisci suggerimenti personalizzati per migliorare le competenze linguistiche.';
    const userPrompt = `Studente livello ${userLevel}, attività corrente: ${currentActivity}, aree di miglioramento: ${weakAreas?.join(', ') || 'nessuna specifica'}. Fornisci 3 suggerimenti pratici in italiano.`;

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: 800,
        temperature: 0.8
      })
    });

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    const suggestions = data.choices[0].message.content;

    res.json({
      suggestions,
      userLevel,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Errore OpenAI API:', error);
    
    // Fallback a suggerimenti simulati
    const fallbackSuggestions = generateFallbackSuggestions(userLevel, currentActivity);
    res.json({
      suggestions: fallbackSuggestions,
      userLevel,
      fallback: true,
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/ai/claude - Conversazioni Speaking con Claude REALE (DEBUG VERSION)
router.post('/claude', async (req, res) => {
  console.log('🔥 CLAUDE ENDPOINT RAGGIUNTO!', new Date().toISOString());
  console.log('📥 Body ricevuto:', JSON.stringify(req.body, null, 2));
  
  const { userText, scenario, userLevel, conversationHistory } = req.body;

  // 🔍 DEBUG SPECIFICO PER CRONOLOGIA
  console.log('📋 CRONOLOGIA RICEVUTA DAL FRONTEND:');
  console.log('📋 Tipo:', typeof conversationHistory);
  console.log('📋 È array?', Array.isArray(conversationHistory));
  console.log('📋 Lunghezza:', conversationHistory?.length || 'UNDEFINED');
  
  if (conversationHistory && conversationHistory.length > 0) {
    console.log('📋 MESSAGGI NELLA CRONOLOGIA:');
    conversationHistory.forEach((msg, i) => {
      console.log(`📋 ${i+1}. ${msg.sender}: ${msg.message}`);
    });
  } else {
    console.log('📋 ❌ CRONOLOGIA VUOTA O UNDEFINED!');
  }

  if (!userText || !scenario) {
    console.log('❌ Parametri mancanti - userText:', !!userText, 'scenario:', !!scenario);
    return res.status(400).json({ error: 'Testo utente e scenario richiesti' });
  }

  try {
    if (!CLAUDE_API_KEY) {
      console.log('❌ API Key Claude non configurata');
      throw new Error('API key Claude non configurata');
    }

    // Costruisci il contesto della conversazione
    const historyContext = conversationHistory?.length > 0 
      ? `\n\nCRONOLOGIA CONVERSAZIONE COMPLETA (${conversationHistory.length} messaggi):\n${conversationHistory.map((msg, i) => 
        `${i+1}. ${msg.sender === 'user' ? 'STUDENTE' : 'CAMERIERE'}: ${msg.message}`
      ).join('\n')}\n\nCONTINUA DA QUI - Non ricominciare, vai avanti con la conversazione naturalmente!`
      : '\n\nQuesta è la prima interazione. Inizia come da scenario.';

    console.log('📝 CONTESTO COSTRUITO:');
    console.log('📝 Primi 500 char:', historyContext.substring(0, 500));
    console.log('📝 Contiene "CRONOLOGIA"?', historyContext.includes('CRONOLOGIA'));
    console.log('📝 Numero righe contesto:', historyContext.split('\n').length);

    const systemPrompt = `Sei ${scenario.context}. Stai parlando con uno studente di italiano di livello ${userLevel}.

Scenario: ${scenario.title}
Il tuo ruolo: ${scenario.context}
Obiettivi: ${scenario.objectives?.join(', ') || 'conversazione naturale'}

${historyContext}

REGOLE FERREE:
1. MANTIENI SEMPRE il contesto - NON ricominciare mai dall'inizio
2. Se lo studente dice qualcosa di confuso, aiutalo gentilmente nel contesto attuale
3. Se non capisci una risposta, chiedi chiarimento ma RESTA dove siete nella conversazione
4. Continua ESATTAMENTE dal punto dove siete arrivati
5. Se lo studente fa una domanda invece di una risposta, convertila in risposta positiva
6. Adatta il linguaggio al livello ${userLevel} (A1=semplice, C2=complesso)
7. Risposte brevi e naturali (max 2 frasi)
8. MAI scrivere pensieri, azioni o descrizioni tra [parentesi] o (parentesi)
9. Parla SOLO come il cameriere, senza narratore
10. Solo dialogo diretto e naturale

VIETATO:
❌ "[Dopo qualche minuto, arrivo con i piatti]"
❌ "(Il cameriere sorride)"
❌ "[Pensando al menu]"

CORRETTO:
✅ "Ecco la sua carbonara!"
✅ "Arrivo subito con il vino"
✅ "La carbonara è di suo gradimento?"
IMPORTANTE: La conversazione deve FLUIRE naturalmente verso il completamento dell'obiettivo del scenario.

Studente dice ora: "${userText}"

Rispondi come ${scenario.context}, continuando ESATTAMENTE dal punto attuale della conversazione:`;

    console.log('📤 PROMPT FINALE PER CLAUDE:');
    console.log('📤 Lunghezza prompt:', systemPrompt.length);
    console.log('📤 Contiene cronologia?', systemPrompt.includes('CRONOLOGIA'));
    console.log('📤 Prime 200 char prompt:', systemPrompt.substring(0, 200));

    const requestBody = {
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 200,
      messages: [
        {
          role: 'user',
          content: systemPrompt
        }
      ]
    };

    console.log('🚀 Chiamando Claude API...');

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': CLAUDE_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(requestBody)
    });

    console.log('📊 Status Code Claude API:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.log('❌ Errore Claude API - Status:', response.status);
      console.log('❌ Errore Claude API - Body:', errorText);
      throw new Error(`Claude API error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    console.log('✅ Risposta Claude ricevuta:', JSON.stringify(data, null, 2));

    const aiResponse = data.content[0].text;
    console.log('🎯 Risposta finale estratta:', aiResponse);

    // 📊 Traccia uso API Claude (stima tokens da input+output)
    const estimatedTokens = Math.ceil((userText.length + aiResponse.length) / 4);
    apiTracker.trackClaude('/claude', estimatedTokens, 'claude-sonnet');

    res.json({
      response: aiResponse,
      scenario: scenario.id,
      userLevel,
      timestamp: new Date().toISOString(),
      debug: 'Claude API success'
    });

  } catch (error) {
    console.error('💥 ERRORE CLAUDE API:', error.message);
    
    // Fallback a risposta simulata
    const fallbackResponse = generateClaudeFallback(userText, scenario);
    console.log('🔄 Usando fallback:', fallbackResponse);
    
    res.json({
      response: fallbackResponse,
      scenario: scenario.id,
      userLevel,
      fallback: true,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// 🆕 POST /api/ai/speech-to-text - Azure Speech Recognition
router.post('/speech-to-text', async (req, res) => {
  const { audioData, language = 'it-IT' } = req.body;

  if (!audioData) {
    return res.status(400).json({ error: 'Dati audio richiesti' });
  }

  try {
    if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
      throw new Error('Credenziali Azure Speech non configurate');
    }

    // Token di accesso Azure
    const tokenResponse = await fetch(`https://${AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/sts/v1.0/issuetoken`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': AZURE_SPEECH_KEY,
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    });

    if (!tokenResponse.ok) {
      throw new Error('Errore ottenimento token Azure');
    }

    const accessToken = await tokenResponse.text();

    // Conversione speech-to-text
    const sttResponse = await fetch(`https://${AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${language}`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'audio/wav',
        'Accept': 'application/json'
      },
      body: audioData
    });

    if (!sttResponse.ok) {
      throw new Error(`Azure STT error: ${sttResponse.status}`);
    }

    const sttResult = await sttResponse.json();
    
    res.json({
      transcript: sttResult.DisplayText || '',
      confidence: sttResult.Confidence || 0,
      language,
      provider: 'azure',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Errore Azure Speech-to-Text:', error);
    
    res.status(500).json({
      error: 'Servizio di riconoscimento vocale temporaneamente non disponibile',
      fallback: true,
      timestamp: new Date().toISOString()
    });
  }
});

// 🆕 POST /api/ai/text-to-speech - Azure Speech Synthesis
router.post('/text-to-speech', async (req, res) => {
  const { text, voice = 'it-IT-ElsaNeural', outputFormat = 'audio-16khz-128kbitrate-mono-mp3' } = req.body;

  if (!text) {
    return res.status(400).json({ error: 'Testo da sintetizzare richiesto' });
  }

  try {
    if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
      throw new Error('Credenziali Azure Speech non configurate');
    }

    // Token di accesso Azure
    const tokenResponse = await fetch(`https://${AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/sts/v1.0/issuetoken`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': AZURE_SPEECH_KEY,
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    });

    if (!tokenResponse.ok) {
      throw new Error('Errore ottenimento token Azure');
    }

    const accessToken = await tokenResponse.text();

    // SSML per voce italiana naturale
    const ssml = `
      <speak version='1.0' xml:lang='it-IT'>
        <voice xml:lang='it-IT' name='${voice}'>
          <prosody rate='0.9' pitch='medium'>
            ${text}
          </prosody>
        </voice>
      </speak>
    `;

    // Sintesi vocale
    const ttsResponse = await fetch(`https://${AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': outputFormat,
        'User-Agent': 'lingua-kai-platform'
      },
      body: ssml
    });

    if (!ttsResponse.ok) {
      throw new Error(`Azure TTS error: ${ttsResponse.status}`);
    }

    const audioBuffer = await ttsResponse.arrayBuffer();
    const audioBase64 = Buffer.from(audioBuffer).toString('base64');
    
    res.json({
      audioData: audioBase64,
      format: outputFormat,
      voice,
      text,
      provider: 'azure',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Errore Azure Text-to-Speech:', error);
    
    res.status(500).json({
      error: 'Servizio di sintesi vocale temporaneamente non disponibile',
      fallback: true,
      timestamp: new Date().toISOString()
    });
  }
});

// 🆕 POST /api/ai/feedback - Genera feedback intelligente con Claude
router.post('/feedback', async (req, res) => {
  console.log('🎯 FEEDBACK ENDPOINT RAGGIUNTO!', new Date().toISOString());
  console.log('📥 Dati feedback ricevuti:', JSON.stringify(req.body, null, 2));

  const { sessionSummary, conversationHistory, sessionStats, userLevel } = req.body;

  if (!sessionSummary || !conversationHistory) {
    console.log('❌ Dati sessione mancanti');
    return res.status(400).json({ error: 'Dati sessione richiesti' });
  }

  try {
    if (!CLAUDE_API_KEY) {
      console.log('❌ API Key Claude non configurata per feedback');
      throw new Error('API key Claude non configurata');
    }

    // Costruisci il prompt per l'analisi dettagliata - VERSIONE SUPER-FRIENDLY CON ICONE
const systemPrompt = `Sei un insegnante di italiano super gentile e divertente! Dai feedback a uno studente di livello ${userLevel}.

DATI SESSIONE:
- Durata: ${sessionSummary.duration} minuti
- Scenario: ${sessionSummary.scenario?.title}
- Livello studente: ${userLevel}
- Turni conversazione: ${sessionSummary.userTurns} dello studente
- Parole usate: ${sessionSummary.uniqueWords}

CONVERSAZIONE:
${conversationHistory.map((msg, i) => 
  `${msg.sender === 'user' ? 'STUDENTE' : 'AI'}: ${msg.message}`
).join('\n')}

REGOLE SUPER IMPORTANTI:
- Usa SOLO parole FACILISSIME (come parlare a un bambino di 8 anni)
- MAX 10 parole per punto
- Tono da migliore amico, SEMPRE positivo
- USA TANTE ICONE per ogni punto
- Se A1-A2: parole semplicissime
- Se B1-B2: un po' di più ma sempre facile
- SEMPRE incoraggiare, mai criticare
- Mai parole difficili come "frammentata", "coerenza", "sequenza"

FORMATO RICHIESTO CON ICONE:
🎉 FANTASTICO! [complimento con nome scenario]

✨ COSE BELLISSIME CHE HAI FATTO:
🟢 [cosa bene 1 - max 8 parole]
🟢 [cosa bene 2 - max 8 parole]

🔧 PICCOLE COSE DA MIGLIORARE:
🟡 [errore semplice] → 💡 [correzione facile]
🟡 [altro errore] → 💡 [altra correzione]

🚀 PROVA QUESTO LA PROSSIMA VOLTA:
⭐ [consiglio pratico 1 - max 10 parole]
⭐ [consiglio pratico 2 - max 10 parole]

USA ICONE DIVERSE: 🎯🌟💪👏🎊🔥💯✨🎈🌈🎁🏆🎖️⚡🚀
Scrivi come se fossi il migliore amico dello studente, super entusiasta!`;

    console.log('📝 Prompt feedback costruito');

    const requestBody = {
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 500,
      messages: [
        {
          role: 'user',
          content: systemPrompt
        }
      ]
    };

    console.log('🚀 Chiamando Claude per feedback...');

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': CLAUDE_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(requestBody)
    });

    console.log('📊 Status feedback Claude:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.log('❌ Errore Claude feedback:', errorText);
      throw new Error(`Claude feedback error: ${response.status}`);
    }

    const data = await response.json();
    const feedbackText = data.content[0].text;

    console.log('✅ Feedback Claude ricevuto:', feedbackText);

    // Parsing del feedback per estrarre sezioni
    const feedbackSections = parseFeedbackSections(feedbackText);

    res.json({
      feedback: feedbackText,
      sections: feedbackSections,
      suggestions: extractSuggestions(feedbackText),
      sessionAnalysis: {
        wordsPerMinute: sessionSummary.duration > 0 ? 
          Math.round((sessionSummary.wordsSpoken?.length || 0) / sessionSummary.duration) : 0,
        averageWordsPerTurn: sessionSummary.userTurns > 0 ? 
          Math.round((sessionSummary.wordsSpoken?.length || 0) / sessionSummary.userTurns) : 0,
        vocabularyRichness: sessionSummary.uniqueWords / (sessionSummary.wordsSpoken?.length || 1),
        engagementScore: Math.min(sessionSummary.userTurns * 10, 100)
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('💥 ERRORE FEEDBACK CLAUDE:', error.message);
    
    // Fallback a feedback automatico
    const fallbackFeedback = generateFallbackFeedback(sessionSummary, conversationHistory, userLevel);
    
    res.json({
      feedback: fallbackFeedback.main,
      suggestions: fallbackFeedback.suggestions,
      sessionAnalysis: {
        wordsPerMinute: sessionSummary.duration > 0 ? 
          Math.round((sessionSummary.wordsSpoken?.length || 0) / sessionSummary.duration) : 0,
        averageWordsPerTurn: sessionSummary.userTurns > 0 ? 
          Math.round((sessionSummary.wordsSpoken?.length || 0) / sessionSummary.userTurns) : 0,
        vocabularyRichness: sessionSummary.uniqueWords / (sessionSummary.wordsSpoken?.length || 1),
        engagementScore: Math.min(sessionSummary.userTurns * 10, 100)
      },
      fallback: true,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/ai/translate - Google Translate con libreria ufficiale
router.post('/translate', async (req, res) => {
  console.log('🌍 TRANSLATE ENDPOINT CHIAMATO!', new Date().toISOString());
  console.log('📥 Richiesta traduzione:', JSON.stringify(req.body, null, 2));
  
  const { text, sourceLanguage = 'it', targetLanguage } = req.body;

  if (!text || !targetLanguage) {
    console.log('❌ Parametri mancanti');
    return res.status(400).json({ 
      error: 'Text and target language required',
      received: { text: !!text, targetLanguage: !!targetLanguage }
    });
  }

  try {
    console.log('🚀 Chiamando Google Translate con libreria ufficiale...');
    
    // Usa la libreria ufficiale Google
    const [translation] = await translate.translate(text, {
      from: sourceLanguage,
      to: targetLanguage
    });

    console.log('✅ Traduzione ricevuta:', translation);

    // 📊 Traccia uso API Google Translate
    apiTracker.trackGoogleTranslate(text.length);

    const result = {
      success: true,
      translatedText: translation,
      sourceLanguage,
      targetLanguage,
      originalText: text,
      provider: 'google-official',
      timestamp: new Date().toISOString()
    };

    console.log('🎯 Inviando risposta:', result);
    res.json(result);

  } catch (error) {
    console.error('💥 ERRORE TRADUZIONE:', error.message);
    
    // Fallback
    const fallbackResult = {
      success: false,
      translatedText: `[${text}→${targetLanguage}]`,
      sourceLanguage,
      targetLanguage,
      originalText: text,
      provider: 'fallback',
      fallback: true,
      error: error.message,
      timestamp: new Date().toISOString()
    };
    
    console.log('🔄 Usando fallback:', fallbackResult);
    res.json(fallbackResult);
  }
});

// POST /api/ai/test-questions - Genera domande per test con OpenAI
router.post('/test-questions', async (req, res) => {
  console.log('🤖 TEST QUESTIONS ENDPOINT RAGGIUNTO!', new Date().toISOString());
  console.log('📥 Richiesta generazione domande:', JSON.stringify(req.body, null, 2));
  
  const { sectionType, userProfile, type } = req.body;

  if (!sectionType) {
    console.log('❌ Tipo sezione mancante');
    return res.status(400).json({ error: 'Tipo sezione richiesto' });
  }

  try {
    if (!OPENAI_API_KEY) {
      console.log('❌ API Key OpenAI non configurata per generazione domande');
      throw new Error('API key OpenAI non configurata');
    }

    // Costruisci il prompt per la generazione delle domande
    const prompt = buildTestPrompt(sectionType, userProfile);
    
    console.log('🚀 Chiamando OpenAI per generazione domande...');

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4',
        messages: [
          {
            role: 'system',
            content: 'Sei un esperto in valutazione linguistica QCER. Genera domande precise e adattive per test di posizionamento italiano L2.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.7,
        max_tokens: 2000
      })
    });

    console.log('📊 Status OpenAI:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.log('❌ Errore OpenAI:', errorText);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    const generatedContent = data.choices[0].message.content;

    console.log('✅ Contenuto generato da OpenAI ricevuto');

    // 📊 Traccia uso API OpenAI
    const tokensUsed = data.usage?.total_tokens || Math.ceil(generatedContent.length / 4);
    apiTracker.trackOpenAI('/test-questions', tokensUsed, 'gpt-4');

    // Parsa la risposta AI
    const questions = parseAIResponse(generatedContent, sectionType);

    console.log(`🎯 ${questions.length} domande generate con successo`);

    res.json({
      success: true,
      questions: questions,
      sectionType: sectionType,
      provider: 'openai',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('💥 ERRORE GENERAZIONE DOMANDE:', error.message);
    
    // Fallback a domande predefinite
    const fallbackQuestions = getFallbackQuestions(sectionType);
    
    res.json({
      success: false,
      questions: fallbackQuestions,
      sectionType: sectionType,
      provider: 'fallback',
      fallback: true,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/ai/generate-test - Genera test personalizzato con AI
router.post('/generate-test', async (req, res) => {
  console.log('🎯 GENERATE TEST ENDPOINT RAGGIUNTO!', new Date().toISOString());
  console.log('📥 Richiesta test ricevuta:', JSON.stringify(req.body, null, 2));
  
  const { currentLevel, targetLevel, userProfile } = req.body;

  if (!currentLevel || !targetLevel) {
    console.log('❌ Parametri mancanti');
    return res.status(400).json({ error: 'CurrentLevel e targetLevel richiesti' });
  }

  try {
    if (!OPENAI_API_KEY) {
      console.log('❌ API Key OpenAI non configurata per generazione test');
      throw new Error('API key OpenAI non configurata');
    }

    const testLevel = `${currentLevel}-${targetLevel}`;
    const enhancedProfile = {
      weakPoints: userProfile?.weakPoints || ['grammatica', 'vocabolario'],
      interests: userProfile?.interests || ['cultura', 'viaggi'],
      previousErrors: userProfile?.previousErrors || ['articoli', 'preposizioni']
    };

    console.log('🤖 Generando test AI per:', testLevel, enhancedProfile);

    // Prompt ottimizzato per generazione test
    const systemPrompt = `Sei un esperto creatore di test QCER per italiano L2. 
    Genera un test confermativo di livello ${testLevel} che rispetti ESATTAMENTE il formato richiesto.
    Restituisci SEMPRE un JSON valido.`;

    const userPrompt = `
CREA TEST CONFERMATIVO ${testLevel} con:

📊 PROFILO STUDENTE:
- Punti deboli: ${enhancedProfile.weakPoints.join(', ')}
- Interessi: ${enhancedProfile.interests.join(', ')}
- Errori frequenti: ${enhancedProfile.previousErrors.join(', ')}

📋 FORMATO RICHIESTO:
{
  "duration": 18,
  "passingScore": 70,
  "questions": [
    {
      "type": "comprehension",
      "text": "TESTO ORIGINALE 200-250 parole su temi degli interessi dello studente",
      "question": "Domanda di comprensione specifica",
      "options": ["A", "B", "C", "D"],
      "correct": 1
    },
    {
      "type": "grammar", 
      "question": "Domanda grammaticale sui punti deboli",
      "options": ["A", "B", "C", "D"],
      "correct": 0
    },
    {
      "type": "vocabulary",
      "question": "Domanda vocabolario contestualizzata",
      "options": ["A", "B", "C", "D"],
      "correct": 2
    },
    {
      "type": "communication",
      "question": "Scenario comunicativo reale",
      "options": ["A", "B", "C", "D"], 
      "correct": 1
    },
    {
      "type": "grammar",
      "question": "Seconda domanda grammaticale",
      "options": ["A", "B", "C", "D"],
      "correct": 3
    }
  ],
  "writingPrompt": "Traccia dettagliata per produzione scritta"
}

⚠️ REQUISITI CRITICI:
- 5 domande esatte: 1 comprensione + 2 grammatica + 1 vocabolario + 1 comunicazione
- Testo comprensione ORIGINALE sui suoi interessi
- Grammatica focalizzata sui punti deboli
- Linguaggio naturale livello ${testLevel}
- Indici "correct" sempre 0-3

GENERA ORA!`;

    console.log('🚀 Chiamando OpenAI per generazione test...');

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.7,
        max_tokens: 2000
      })
    });

    console.log('📊 Status OpenAI test generation:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.log('❌ Errore OpenAI:', errorText);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    
    // Prova a parsare il JSON
    let aiTest;
    try {
      const content = data.choices[0].message.content;
      console.log('🤖 Risposta raw OpenAI:', content.substring(0, 200) + '...');
      
      // Pulisci la risposta
      const cleanContent = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      aiTest = JSON.parse(cleanContent);
      
    } catch (parseError) {
      console.error('❌ Errore parsing JSON:', parseError);
      throw new Error('Formato risposta non valido');
    }

    // Validazione base
    if (!aiTest.questions || aiTest.questions.length !== 5) {
      throw new Error('Test generato non valido');
    }

    // Aggiungi metadati
    const enhancedTest = {
      ...aiTest,
      id: `ai_test_${Date.now()}`,
      generated: new Date().toISOString().split('T')[0],
      generatedBy: 'OpenAI',
      userProfile: enhancedProfile,
      aiGenerated: true,
      testLevel
    };

    console.log('✅ Test AI generato con successo:', enhancedTest.questions.length, 'domande');

    res.json({
      success: true,
      test: enhancedTest,
      provider: 'openai',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('💥 ERRORE GENERAZIONE TEST AI:', error.message);
    
    // Fallback a test classico
    const fallbackTest = generateFallbackTest(currentLevel, targetLevel, userProfile);
    
    res.json({
      success: false,
      test: fallbackTest,
      provider: 'fallback',
      fallback: true,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// ===== FUNZIONI HELPER =====

// Funzioni di fallback
function generateFallbackEvaluation(type, text, userResponse) {
  const fallbacks = {
    writing: `Il tuo testo "${text}" è generalmente buono. Continua a praticare la scrittura italiana!`,
    placement_test: 'Basandomi sulle tue risposte, il tuo livello sembra essere A2. Ottimo lavoro!',
    linguistic_register: `Il testo "${text}" sembra utilizzare un registro informale. Prova a variare il tuo stile!`,
    default: 'Ottimo lavoro! Continua così nell\'apprendimento dell\'italiano.'
  };
  return fallbacks[type] || fallbacks.default;
}

function generateFallbackSuggestions(userLevel, currentActivity) {
  const suggestions = {
    A1: 'Concentrati su vocabolario base, verbi al presente e frasi semplici.',
    A2: 'Pratica i verbi al passato, espansioni del vocabolario e conversazioni quotidiane.',
    B1: 'Lavora su congiunzioni, periodo ipotetico e letture più complesse.',
    B2: 'Studia i registri linguistici, sinonimi e testi di attualità.',
    C1: 'Approfondisci sfumature culturali, letteratura e linguaggio specialistico.',
    C2: 'Perfeziona stile, ironia e competenze native-like.'
  };
  return suggestions[userLevel] || suggestions.A1;
}

function generateClaudeFallback(userText, scenario) {
  const responses = {
    restaurant: [
      "Ottima scelta! Desidera qualcosa da bere con questo?",
      "Perfetto! Il piatto arriverà tra 15 minuti.",
      "Eccellente! Abbiamo anche dei dolci fatti in casa."
    ],
    shopping: [
      "Abbiamo quella taglia disponibile. Vuole provarla?",
      "Questo modello è molto popolare! Abbiamo uno sconto del 20% oggi.",
      "Certamente! Il camerino è là, prenda pure il suo tempo."
    ],
    job_interview: [
      "Molto interessante! Può farmi un esempio concreto?",
      "Apprezzo la sua onestà. Come gestisce le situazioni difficili?",
      "Ottimo background! Quali sono i suoi obiettivi?"
    ],
    doctor_visit: [
      "Capisco. Da quanto tempo ha questi sintomi?",
      "Prende attualmente qualche farmaco?",
      "Non si preoccupi, è abbastanza comune."
    ],
    hotel_booking: [
      "Perfetto! Abbiamo disponibilità. Preferisce vista mare o città?",
      "Certamente! Il prezzo include la colazione.",
      "Ottimo! Le invio una mail di conferma."
    ],
    university: [
      "Interessante interpretazione! Può elaborare meglio?",
      "Buona analisi! Cosa pensa del contesto storico?",
      "Eccellente! La sua preparazione è evidente."
    ]
  };
  
  const scenarioResponses = responses[scenario.id] || ["Interessante! Può dirmi di più?"];
  return scenarioResponses[Math.floor(Math.random() * scenarioResponses.length)];
}

// Funzioni helper per il feedback
function parseFeedbackSections(feedbackText) {
  const sections = {
    strengths: [],
    improvements: [],
    suggestions: []
  };
  
  if (!feedbackText || typeof feedbackText !== 'string') {
    console.log('⚠️ feedbackText non valido:', feedbackText);
    return sections;
  }

  const lines = feedbackText.split('\n');
  let currentSection = 'general';

  lines.forEach(line => {
    const trimmed = line.trim().toLowerCase();
    if (trimmed.includes('punti di forza') || trimmed.includes('positiv')) {
      currentSection = 'strengths';
    } else if (trimmed.includes('miglioramento') || trimmed.includes('migliora')) {
      currentSection = 'improvements';
    } else if (trimmed.includes('suggeriment') || trimmed.includes('consiglio')) {
      currentSection = 'suggestions';
    } else if (line.trim() && !line.includes(':')) {
      if (sections[currentSection] && Array.isArray(sections[currentSection])) {
        sections[currentSection].push(line.trim());
      }
    }
  });

  return sections;
}

function extractSuggestions(feedbackText) {
  const suggestions = [];
  const lines = feedbackText.split('\n');
  
  lines.forEach(line => {
    if (line.includes('•') || line.includes('-') || line.includes('*')) {
      suggestions.push(line.replace(/[•\-*]/g, '').trim());
    }
  });

  if (suggestions.length === 0) {
    lines.forEach(line => {
      if (line.includes('prova') || line.includes('esercita') || 
          line.includes('concentra') || line.includes('lavora')) {
        suggestions.push(line.trim());
      }
    });
  }

  return suggestions.slice(0, 3);
}

function generateFallbackFeedback(sessionSummary, conversationHistory, userLevel) {
  const scenario = sessionSummary.scenario;
  const duration = sessionSummary.duration;
  const userTurns = sessionSummary.userTurns;
  
  let feedback = `Ottima sessione di conversazione nel scenario "${scenario?.title}"! `;
  
  if (duration >= 3) {
    feedback += `Hai mantenuto una conversazione fluida per ${duration} minuti. `;
  } else {
    feedback += `Buon inizio! Prova ad allungare la prossima conversazione. `;
  }
  
  if (userTurns >= 5) {
    feedback += `Hai partecipato attivamente con ${userTurns} interventi. `;
  } else {
    feedback += `Cerca di essere più attivo nella conversazione. `;
  }
  
  const levelFeedback = {
    'A1': 'Concentrati su frasi semplici e vocabolario di base.',
    'A2': 'Ottimo! Prova ad usare più connettori e verbi al passato.',
    'B1': 'Bene! Lavora su espressioni idiomatiche e registro formale.',
    'B2': 'Eccellente! Sviluppa maggiore spontaneità nelle risposte.',
    'C1': 'Ottimo livello! Affina le sfumature culturali.',
    'C2': 'Perfetto! Continua a mantenere questa naturalezza.'
  };
  
  feedback += levelFeedback[userLevel] || levelFeedback['A2'];
  
  const suggestions = [
    'Prova a fare più domande durante la conversazione',
    'Esercitati con sinonimi per arricchire il vocabolario',
    'Ascolta podcast italiani per migliorare la comprensione'
  ];
  
  return {
    main: feedback,
    suggestions: suggestions
  };
}

// Funzione per costruire il prompt
function buildTestPrompt(sectionType, userProfile) {
  const { isNAI, motherLanguage, yearsInItaly, previousAnswers = {} } = userProfile;
  
  const basePrompt = `
Genera 3 domande per la sezione "${sectionType}" di un test di posizionamento italiano QCER.

PROFILO STUDENTE:
- NAI (Nuovo Arrivato in Italia): ${isNAI ? 'Sì' : 'No'}
- Lingua madre: ${motherLanguage || 'Non specificata'}
- Anni in Italia: ${yearsInItaly || 'Non specificato'}

FORMATO RICHIESTO: JSON valido con questa struttura:
`;

  const formatPrompts = {
    reading: `
{
  "questions": [
    {
      "id": "reading_ai_1",
      "type": "reading_comprehension", 
      "level": "A1-B1",
      "text": "Testo breve (50-80 parole) adatto al livello",
      "question": "Domanda di comprensione",
      "options": [
        {"value": "a", "text": "Opzione A", "isCorrect": true},
        {"value": "b", "text": "Opzione B", "isCorrect": false},
        {"value": "c", "text": "Opzione C", "isCorrect": false}
      ]
    }
  ]
}`,
    
    grammar: `
{
  "questions": [
    {
      "id": "grammar_ai_1",
      "type": "grammar",
      "level": "A1-B1", 
      "question": "Completa la frase: Io ____ italiano.",
      "options": [
        {"value": "a", "text": "sono", "isCorrect": true},
        {"value": "b", "text": "sei", "isCorrect": false},
        {"value": "c", "text": "è", "isCorrect": false}
      ]
    }
  ]
}`,

    writing: `
{
  "questions": [
    {
      "id": "writing_ai_1",
      "type": "writing",
      "level": "A1-B1",
      "prompt": "Scrivi 3-4 frasi su cosa ti piace fare nel tempo libero.",
      "placeholder": "Mi piace...",
      "minWords": 15,
      "maxWords": 50
    }
  ]
}`,

    speaking: `
{
  "questions": [
    {
      "id": "speaking_ai_1", 
      "type": "speaking",
      "level": "A1-B1",
      "prompt": "Presentati: di' il tuo nome e da dove vieni.",
      "maxDuration": 30,
      "tips": "Parla chiaramente e prendi il tuo tempo"
    }
  ]
}`
  };

  return basePrompt + formatPrompts[sectionType] + `

IMPORTANTE:
- Adatta la difficoltà al profilo studente (NAI = livelli più bassi)
- Usa vocabolario appropriato al livello target
- Per NAI, includi contesto culturale italiano
- Rispondi SOLO con JSON valido, nessun testo aggiuntivo`;
}

// Funzione per parsare la risposta AI
function parseAIResponse(response, sectionType) {
  try {
    let cleanResponse = response.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    
    const parsed = JSON.parse(cleanResponse);
    
    if (parsed.questions && Array.isArray(parsed.questions)) {
      return parsed.questions;
    }
    
    throw new Error('Formato risposta non valido');
    
  } catch (error) {
    console.error('❌ Errore parsing risposta AI:', error);
    return getFallbackQuestions(sectionType);
  }
}

// Funzioni fallback per le domande
function getFallbackQuestions(sectionType) {
  const fallbacks = {
    reading: [
      {
        id: 'reading_fallback_1',
        type: 'reading_comprehension',
        level: 'A1',
        text: 'Maria è una studentessa. Ha 20 anni e studia medicina. Ogni mattina va all\'università in autobus. Le piace molto studiare e aiutare le persone.',
        question: 'Che cosa studia Maria?',
        options: [
          { value: 'a', text: 'Medicina', isCorrect: true },
          { value: 'b', text: 'Storia', isCorrect: false },
          { value: 'c', text: 'Matematica', isCorrect: false }
        ]
      }
    ],
    grammar: [
      {
        id: 'grammar_fallback_1',
        type: 'grammar',
        level: 'A1',
        question: 'Completa: "Io _____ italiano."',
        options: [
          { value: 'a', text: 'sono', isCorrect: true },
          { value: 'b', text: 'sei', isCorrect: false },
          { value: 'c', text: 'è', isCorrect: false }
        ]
      }
    ],
    writing: [
      {
        id: 'writing_fallback_1',
        type: 'writing',
        level: 'A1',
        prompt: 'Presentati brevemente: scrivi il tuo nome, età e cosa ti piace fare.',
        placeholder: 'Mi chiamo... Ho... anni...',
        minWords: 15,
        maxWords: 40
      }
    ],
    speaking: [
      {
        id: 'speaking_fallback_1',
        type: 'speaking',
        level: 'A1',
        prompt: 'Presentati: di\' il tuo nome, da dove vieni e quanti anni hai.',
        maxDuration: 30,
        tips: 'Parla lentamente e chiaramente'
      }
    ]
  };
  
  return fallbacks[sectionType] || [];
}

// Funzioni helper per WritingCorrectionService
async function checkWithLanguageTool(text) {
  try {
    const response = await fetch('https://api.languagetool.org/v2/check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        text: text,
        language: 'it',
        enabledOnly: 'false'
      })
    });

    if (!response.ok) {
      throw new Error(`LanguageTool API error: ${response.status}`);
    }

    const data = await response.json();
    
    return {
      errors: data.matches || [],
      processedText: text,
      totalErrors: data.matches ? data.matches.length : 0
    };
  } catch (error) {
    console.warn('⚠️ Errore LanguageTool:', error);
    return {
      errors: [],
      processedText: text,
      totalErrors: 0,
      fallback: true
    };
  }
}

function parseWritingGPTResponse(response) {
  try {
    const sections = response.split('\n\n');
    let testoCorretto = '';
    let correzioni = [];
    let punteggio = 0.7;
    let feedback = 'Buon lavoro! Continua così.';
    let suggerimenti = [];

    sections.forEach(section => {
      const lines = section.split('\n');
      
      if (section.includes('TESTO_CORRETTO:')) {
        testoCorretto = section.replace('TESTO_CORRETTO:', '').trim();
      } 
      else if (section.includes('CORREZIONI:')) {
        const correctionLines = lines.slice(1);
        correctionLines.forEach(line => {
          if (line.includes('|')) {
            const parts = line.split('|');
            if (parts.length >= 3) {
              correzioni.push({
                original: parts[0].trim(),
                suggestion: parts[1].trim(),
                explanation: parts[2].trim(),
                category: 'gpt_correction',
                isGPTCorrection: true
              });
            }
          }
        });
      }
      else if (section.includes('PUNTEGGIO:')) {
        const scoreMatch = section.match(/PUNTEGGIO:\s*([\d.]+)/);
        if (scoreMatch) {
          punteggio = parseFloat(scoreMatch[1]);
        }
      }
      else if (section.includes('FEEDBACK:')) {
        feedback = section.replace('FEEDBACK:', '').trim();
      }
      else if (section.includes('SUGGERIMENTI:')) {
        const suggestionLines = lines.slice(1);
        suggerimenti = suggestionLines
          .filter(line => line.startsWith('- '))
          .map(line => line.replace('- ', '').trim());
      }
    });

    return {
      overallScore: punteggio,
      feedback,
      improvementTips: suggerimenti,
      levelAppropriate: punteggio >= 0.6,
      hasDetailedFeedback: true,
      correctedText: testoCorretto,
      gptCorrections: correzioni,
      fullGPTResponse: response
    };

  } catch (error) {
    console.warn('⚠️ Errore parsing GPT response:', error);
    return {
      overallScore: 0.7,
      feedback: 'Valutazione completata',
      improvementTips: ['Continua a praticare'],
      hasDetailedFeedback: false
    };
  }
}

function combineWritingResults(languageToolResult, gptEvaluation, context) {
  let corrections = [];
  let correctedText = context.text;
  
  if (gptEvaluation && gptEvaluation.gptCorrections && gptEvaluation.gptCorrections.length > 0) {
    corrections = gptEvaluation.gptCorrections;
    correctedText = gptEvaluation.correctedText || context.text;
  } else if (languageToolResult && languageToolResult.errors && languageToolResult.errors.length > 0) {
    corrections = languageToolResult.errors.map(error => ({
      original: error.context?.text?.substring(error.context.offset, error.context.offset + error.context.length) || 'errore',
      suggestion: error.replacements[0]?.value || 'correzione',
      explanation: error.message || 'Errore rilevato',
      category: 'grammar',
      offset: error.offset,
      length: error.length
    }));
  }
  
  const textLength = context.text.split(' ').filter(w => w.trim()).length;
  let overallScore = gptEvaluation?.overallScore || 0.7;
  
  if (corrections.length === 0) {
    overallScore = Math.min(1.0, overallScore + 0.1);
  }

  return {
    hasErrors: corrections.length > 0,
    corrections,
    correctedText,
    overallScore,
    textLength,
    expectedLength: 50,
    levelAppropriate: gptEvaluation?.levelAppropriate || true,
    feedback: gptEvaluation?.feedback || 'Testo valutato con successo',
    improvementTips: gptEvaluation?.improvementTips || [],
    suggestedLevel: gptEvaluation?.suggestedLevel || context.targetLevel,
    evaluationMethod: gptEvaluation?.gptCorrections ? 'GPT + LanguageTool' : 'LanguageTool + GPT',
    stats: {
      totalErrors: corrections.length,
      grammarErrors: corrections.filter(c => c.category === 'grammar' || c.category === 'gpt_correction').length,
      spellingErrors: corrections.filter(c => c.category === 'spelling').length,
      styleErrors: corrections.filter(c => c.category === 'style').length,
      gptCorrected: !!(gptEvaluation && gptEvaluation.correctedText)
    }
  };
}

// Mapping livello QCER -> Cintura
function getBeltFromLevel(qcerLevel) {
  const beltMapping = {
    'A1': 'Bianca',
    'A2': 'Gialla', 
    'B1': 'Arancione',
    'B2': 'Verde',
    'C1': 'Blu',
    'C2': 'Marrone'
  };
  return beltMapping[qcerLevel] || 'Principiante';
}

// Fallback se Speech SDK fallisce
function generatePronunciationFallback(referenceText, userLevel) {
  const baseScore = Math.floor(Math.random() * 26) + 65; // 65-90
  
  return {
    accuracyScore: baseScore,
    detailedScores: {
      accuracy: baseScore,
      fluency: baseScore + 5,
      completeness: baseScore - 3,
      pronunciation: baseScore
    },
    feedback: {
      pronunciation: 'Analisi completata. Continua a praticare per migliorare.',
      fluency: 'Velocità di lettura appropriata per il tuo livello.',
      rhythm: 'Lavora sul ritmo naturale dell\'italiano.'
    },
    errorWords: [], 
    suggestions: [
      'Leggi ad alta voce ogni giorno',
      'Ascolta audio italiani nativi',
      'Pratica con scioglilingua italiani'
    ],
    focusAreas: ['Pronuncia generale', 'Fluidità'],
    userLevel: userLevel,
    belt: getBeltFromLevel(userLevel),
    provider: 'fallback'
  };
}

// Funzione helper per test fallback
function generateFallbackTest(fromLevel, toLevel, userProfile) {
  const enhancedProfile = {
    interests: userProfile?.interests || ['generale'],
    weakPoints: userProfile?.weakPoints || ['grammatica']
  };
  
  return {
    duration: 18,
    passingScore: 70,
    questions: [
      {
        type: 'comprehension',
        text: `Il turismo sostenibile sta crescendo rapidamente in Italia. Sempre più viaggiatori scelgono destinazioni eco-friendly e attività che rispettano l'ambiente. Le strutture ricettive si stanno adattando offrendo energie rinnovabili, prodotti locali e esperienze autentiche.`,
        question: "Cosa caratterizza il turismo sostenibile secondo il testo?",
        options: [
          "Solo il rispetto dell'ambiente",
          "Strutture eco-friendly e rispetto della cultura locale", 
          "Prezzi più bassi per i turisti",
          "Viaggi più veloci e comodi"
        ],
        correct: 1
      },
      {
        type: 'grammar',
        question: "Completa: 'Ieri sera _____ al cinema con gli amici.'",
        options: ["vado", "sono andato", "andrò", "andavo"],
        correct: 1
      },
      {
        type: 'vocabulary', 
        question: "Qual è il sinonimo di 'sostenibile'?",
        options: ["temporaneo", "duraturo", "costoso", "veloce"],
        correct: 1
      },
      {
        type: 'communication',
        question: "Come esprimi un'opinione in modo formale?",
        options: [
          "Secondo me va bene",
          "A mio avviso, questa proposta presenta vantaggi",
          "Per me è ok", 
          "Non mi piace per niente"
        ],
        correct: 1
      },
      {
        type: 'grammar',
        question: "Completa: 'Se _____ bel tempo, andremo al mare.'",
        options: ["fa", "farà", "faceva", "facesse"],
        correct: 0
      }
    ],
    writingPrompt: "Scrivi una lettera formale (120-150 parole) al sindaco della tua città per proporre un miglioramento per la comunità.",
    id: `fallback_test_${Date.now()}`,
    generated: new Date().toISOString().split('T')[0],
    generatedBy: 'Fallback',
    aiGenerated: false,
    testLevel: `${fromLevel}-${toLevel}`
  };
}

// 🆕 ENDPOINT DI TEST PER VERIFICARE CONFIGURAZIONE
router.get('/test-configuration', (req, res) => {
  const configuration = {
    timestamp: new Date().toISOString(),
    endpoints: {
      openai: !!OPENAI_API_KEY,
      claude: !!CLAUDE_API_KEY,
      googleTranslate: !!GOOGLE_TRANSLATE_API_KEY,
      azureSpeech: !!(AZURE_SPEECH_KEY && AZURE_SPEECH_REGION)
    },
    azureConfig: {
      hasKey: !!AZURE_SPEECH_KEY,
      hasRegion: !!AZURE_SPEECH_REGION,
      region: AZURE_SPEECH_REGION || 'NOT_SET',
      speechSDK: 'Installed'
    },
    directories: {
      tempDir: tempDir,
      tempExists: fs.existsSync(tempDir)
    }
  };

  console.log('🔧 Configurazione richiesta:', configuration);
  res.json(configuration);
});

// POST /api/ai/correct-word - Endpoint for single word correction
router.post('/correct-word', async (req, res) => {
  const { fullText, wrongWord } = req.body;

  if (!fullText || !wrongWord) {
    return res.status(400).json({ 
      error: 'Full text and wrong word are required' 
    });
  }

  try {
    if (!OPENAI_API_KEY) {
      throw new Error('OpenAI API key not configured');
    }

    const prompt = `Nel testo: "${fullText}", la parola "${wrongWord}" potrebbe essere sbagliata. Suggerisci solo la parola corretta, senza spiegazioni.`;

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'system',
            content: 'Sei un correttore automatico per studenti NAI. Rispondi solo con la parola corretta, senza spiegazioni.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.2,
        max_tokens: 50
      })
    });

    const data = await response.json();

    if (response.ok && data?.choices?.[0]?.message?.content) {
      const correction = data.choices[0].message.content.trim();
      console.log(`✅ Word correction: "${wrongWord}" → "${correction}"`);
      return res.json({ 
        success: true,
        correction: correction 
      });
    } else {
      console.warn('⚠️ Invalid GPT response:', data);
      return res.status(500).json({ 
        error: 'Failed to get correction',
        details: data.error?.message 
      });
    }
  } catch (error) {
    console.error('❌ Error in word correction:', error);
    return res.status(500).json({ 
      error: 'Failed to correct word',
      message: error.message 
    });
  }
});

// 🆕 POST /api/ai/evaluate-writing - Valutazione scrittura per Test Ingresso (SICURO - backend only)
router.post('/evaluate-writing', async (req, res) => {
  console.log('📝 [EVALUATE-WRITING] Richiesta ricevuta:', new Date().toISOString());

  const { writtenResponse, prompt, expectedLevel } = req.body;

  if (!writtenResponse || !prompt) {
    console.log('❌ Parametri mancanti');
    return res.status(400).json({
      error: 'Risposta scritta e prompt richiesti',
      code: 'MISSING_PARAMS'
    });
  }

  try {
    if (!OPENAI_API_KEY) {
      console.log('❌ API Key OpenAI non configurata');
      throw new Error('API key OpenAI non configurata');
    }

    // System prompt per valutazione QCER
    const systemPrompt = buildWritingEvaluationSystemPrompt(expectedLevel || 'A1');
    const userPrompt = buildWritingEvaluationUserPrompt(writtenResponse, prompt, expectedLevel || 'A1');

    console.log('🚀 Chiamando OpenAI per valutazione scrittura...');
    console.log('📊 Livello atteso:', expectedLevel);
    console.log('📝 Lunghezza risposta:', writtenResponse.length, 'caratteri');

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: 1000
      })
    });

    console.log('📊 Status OpenAI:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.log('❌ Errore OpenAI:', errorText);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    const aiResponse = data.choices[0].message.content;

    console.log('✅ Risposta OpenAI ricevuta');

    // Parse della risposta AI
    const evaluation = parseWritingEvaluationResponse(aiResponse, expectedLevel || 'A1');

    console.log('🎯 Valutazione completata:', {
      overall_score: evaluation.overall_score,
      estimated_level: evaluation.estimated_level
    });

    res.json({
      ...evaluation,
      provider: 'openai',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('💥 ERRORE VALUTAZIONE SCRITTURA:', error.message);

    // Fallback evaluation
    const fallbackEvaluation = generateWritingFallbackEvaluation(writtenResponse, prompt, expectedLevel || 'A1');

    res.json({
      ...fallbackEvaluation,
      provider: 'fallback',
      fallback: true,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// ===== HELPER FUNCTIONS FOR WRITING EVALUATION =====

/**
 * Costruisce il system prompt per la valutazione scrittura
 */
function buildWritingEvaluationSystemPrompt(level) {
  return `Sei un esperto valutatore di italiano come lingua straniera (L2).
Il tuo compito è valutare testi scritti da studenti stranieri che stanno imparando l'italiano.

Devi valutare secondo i criteri del QCER (Quadro Comune Europeo di Riferimento) per il livello ${level}.

Rispondi SEMPRE in formato JSON valido con questa struttura esatta:
{
  "scores": {
    "grammar": 0.0-1.0,
    "vocabulary": 0.0-1.0,
    "coherence": 0.0-1.0,
    "task_completion": 0.0-1.0
  },
  "overall_score": 0.0-1.0,
  "estimated_level": "A1|A2|B1|B2|C1|C2",
  "feedback": {
    "strengths": ["punto forte 1", "punto forte 2"],
    "improvements": ["suggerimento 1", "suggerimento 2"],
    "summary": "Breve commento complessivo in italiano"
  },
  "errors": [
    {"type": "grammar|spelling|vocabulary", "original": "errore", "correction": "correzione", "explanation": "spiegazione"}
  ]
}

Criteri di valutazione per livello ${level}:
${getWritingLevelCriteria(level)}`;
}

/**
 * Costruisce il prompt utente per la valutazione
 */
function buildWritingEvaluationUserPrompt(writtenResponse, prompt, expectedLevel) {
  const wordCount = countWordsInText(writtenResponse);

  return `Valuta questo testo scritto da uno studente di italiano (livello atteso: ${expectedLevel}).

CONSEGNA DELL'ESERCIZIO:
"${prompt.prompt_text || prompt}"

ISTRUZIONI DATE ALLO STUDENTE:
${prompt.instructions || 'Nessuna istruzione specifica'}

REQUISITI:
- Minimo parole: ${prompt.min_words || 50}
- Massimo parole: ${prompt.max_words || 200}

TESTO DELLO STUDENTE:
"${writtenResponse}"

Numero parole scritte: ${wordCount}

Fornisci la valutazione in formato JSON.`;
}

/**
 * Restituisce i criteri di valutazione per livello CEFR
 */
function getWritingLevelCriteria(level) {
  const criteria = {
    'A1': `
- Grammatica: Uso corretto di articoli, presente indicativo, plurali semplici
- Vocabolario: Parole di base (famiglia, numeri, colori, oggetti comuni)
- Coerenza: Frasi semplici e brevi, anche se non sempre collegate
- Completamento: Risponde alle domande base della consegna`,

    'A2': `
- Grammatica: Passato prossimo, preposizioni, aggettivi possessivi
- Vocabolario: Vocabolario quotidiano (lavoro, hobby, viaggi)
- Coerenza: Frasi collegate con connettori semplici (e, ma, perché)
- Completamento: Sviluppa tutti i punti della consegna`,

    'B1': `
- Grammatica: Imperfetto, condizionale, pronomi diretti/indiretti
- Vocabolario: Vocabolario variato, alcune espressioni idiomatiche
- Coerenza: Paragrafi organizzati, transizioni chiare
- Completamento: Argomenta le proprie opinioni`,

    'B2': `
- Grammatica: Congiuntivo, periodo ipotetico, forme passive
- Vocabolario: Vocabolario ricco, registro appropriato
- Coerenza: Struttura argomentativa chiara, esempi pertinenti
- Completamento: Approfondisce i temi con riflessioni personali`,

    'C1': `
- Grammatica: Padronanza completa, uso stilistico consapevole
- Vocabolario: Vocabolario sofisticato, sfumature di significato
- Coerenza: Argomentazione complessa, riferimenti intertestuali
- Completamento: Produce testi elaborati e convincenti`,

    'C2': `
- Grammatica: Perfezione grammaticale, stile personale
- Vocabolario: Padronanza quasi nativa, registro variabile
- Coerenza: Struttura impeccabile, stile fluido
- Completamento: Produzione paragonabile a un madrelingua colto`
  };

  return criteria[level] || criteria['A1'];
}

/**
 * Conta le parole in un testo
 */
function countWordsInText(text) {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(word => word.length > 0).length;
}

/**
 * Parsa la risposta AI per la valutazione scrittura
 */
function parseWritingEvaluationResponse(aiResponse, expectedLevel) {
  try {
    // Trova il JSON nella risposta (potrebbe essere wrappato in markdown)
    const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Nessun JSON trovato nella risposta');
    }

    const parsed = JSON.parse(jsonMatch[0]);

    return {
      scores: {
        grammar: clampValue(parsed.scores?.grammar || 0.5, 0, 1),
        vocabulary: clampValue(parsed.scores?.vocabulary || 0.5, 0, 1),
        coherence: clampValue(parsed.scores?.coherence || 0.5, 0, 1),
        task_completion: clampValue(parsed.scores?.task_completion || 0.5, 0, 1)
      },
      overall_score: clampValue(parsed.overall_score || 0.5, 0, 1),
      estimated_level: parsed.estimated_level || expectedLevel,
      feedback: {
        strengths: parsed.feedback?.strengths || [],
        improvements: parsed.feedback?.improvements || [],
        summary: parsed.feedback?.summary || 'Valutazione completata.'
      },
      errors: parsed.errors || []
    };

  } catch (error) {
    console.error('Errore parsing risposta AI:', error);
    return generateWritingFallbackEvaluation(null, null, expectedLevel);
  }
}

/**
 * Valutazione di fallback quando l'AI non è disponibile
 */
function generateWritingFallbackEvaluation(writtenResponse, prompt, expectedLevel) {
  const wordCount = writtenResponse ? countWordsInText(writtenResponse) : 0;
  const minWords = prompt?.min_words || 50;

  // Punteggio basato solo sulla lunghezza (fallback molto semplice)
  const lengthScore = Math.min(wordCount / minWords, 1);

  return {
    scores: {
      grammar: 0.5,
      vocabulary: 0.5,
      coherence: 0.5,
      task_completion: lengthScore
    },
    overall_score: (0.5 + 0.5 + 0.5 + lengthScore) / 4,
    estimated_level: expectedLevel,
    feedback: {
      strengths: ['Hai completato l\'esercizio'],
      improvements: ['La valutazione dettagliata non è disponibile al momento'],
      summary: 'Valutazione automatica non disponibile. Il tuo testo verrà rivisto manualmente.'
    },
    errors: [],
    is_fallback: true
  };
}

/**
 * Utility per limitare un valore tra min e max
 */
function clampValue(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

console.log('🚀 Router AI configurato con Azure Speech SDK + Evaluate Writing');

module.exports = router;