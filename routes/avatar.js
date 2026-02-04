const express = require('express');
const router = express.Router();

// ================================
// VALIDAZIONE CINTURE PER LIVELLO
// ================================
const BELT_REQUIREMENTS = {
  'A1': 'yellow belt',    // Corretto - coerente con levelSystem
  'A2': 'orange belt',    // Corretto
  'B1': 'green belt',     // Corretto  
  'B2': 'blue belt',      // Corretto
  'C1': 'brown belt',     // Corretto
  'C2': 'black belt'      // Corretto
};

function validateBeltInPrompt(prompt, userLevel) {
  const requiredBelt = BELT_REQUIREMENTS[userLevel];
  const allBelts = Object.values(BELT_REQUIREMENTS);
  
  // Controlla che NON ci siano altre cinture
  for (let belt of allBelts) {
    if (belt !== requiredBelt && prompt.toLowerCase().includes(belt)) {
      return {
        valid: false,
        error: `Non puoi usare "${belt}". Il tuo livello richiede "${requiredBelt}".`
      };
    }
  }
  
  // Controlla che ci sia la cintura corretta
  if (!prompt.toLowerCase().includes(requiredBelt)) {
    return {
      valid: false,
      error: `Devi includere "${requiredBelt}" nel tuo avatar.`
    };
  }
  
  return { valid: true };
}

// ================================
// WAIFU DIFFUSION AVATAR ENDPOINTS  
// ================================

// POST /api/avatar/generate-waifu - Genera avatar con Waifu Diffusion
router.post('/generate-waifu', async (req, res) => {
  console.log('🎨 POST /api/avatar/generate-waifu', new Date().toISOString());
  console.log('📥 Richiesta Waifu:', JSON.stringify(req.body, null, 2));
  
  try {
    const { userId, userLevel, replicateParams, metadata } = req.body;

    // Validazione input
    if (!userId || !userLevel || !replicateParams) {
      return res.status(400).json({
        success: false,
        error: 'userId, userLevel e replicateParams richiesti',
        timestamp: new Date().toISOString()
      });
    }

    // VALIDAZIONE CINTURA PER LIVELLO
    const beltValidation = validateBeltInPrompt(replicateParams.prompt, userLevel);
    if (!beltValidation.valid) {
      console.log(`❌ Validazione cintura fallita: ${beltValidation.error}`);
      return res.status(400).json({
        success: false,
        error: beltValidation.error,
        requiredBelt: BELT_REQUIREMENTS[userLevel],
        userLevel: userLevel,
        timestamp: new Date().toISOString()
      });
    }

    console.log(`✅ Cintura validata: ${BELT_REQUIREMENTS[userLevel]} per livello ${userLevel}`);

    // CONTROLLO LIMITE: 1 AVATAR PER LIVELLO
    const db = req.app.locals.db.getData();
    const existingAvatarForLevel = (db.waifu_avatars || []).find(
      avatar => avatar.userId === userId.toString() && avatar.userLevel === userLevel
    );

    if (existingAvatarForLevel) {
      console.log(`❌ Avatar già esistente per livello ${userLevel}`);
      return res.status(409).json({
        success: false,
        error: `Hai già un avatar per il livello ${userLevel}. Ogni cintura può avere solo un avatar!`,
        existingAvatar: {
          id: existingAvatarForLevel.id,
          url: existingAvatarForLevel.primaryUrl,
          generatedAt: existingAvatarForLevel.generatedAt
        },
        userLevel: userLevel,
        timestamp: new Date().toISOString()
      });
    }

    console.log(`✅ Nessun avatar esistente per livello ${userLevel}, procedo con la generazione`);

    // API Key Replicate
    const REPLICATE_API_TOKEN = process.env.REPLICATE_API_TOKEN;
    
    if (!REPLICATE_API_TOKEN) {
      throw new Error('REPLICATE_API_TOKEN non configurato');
    }

    console.log('🚀 Chiamando Replicate API...');

    // Chiamata a Replicate con Flux Schnell
    const replicateResponse = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: {
        'Authorization': `Token ${REPLICATE_API_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        version: 'black-forest-labs/flux-schnell',
        input: replicateParams
      })
    });

    if (!replicateResponse.ok) {
      const error = await replicateResponse.text();
      throw new Error(`Replicate API error: ${replicateResponse.status} - ${error}`);
    }

    const prediction = await replicateResponse.json();
    console.log('📨 Risposta Replicate:', prediction.id);

    // Attendi completamento (polling)
    let finalPrediction = prediction;
    let attempts = 0;
    const maxAttempts = 30; // 5 minuti max

    while (finalPrediction.status === 'starting' || finalPrediction.status === 'processing') {
      if (attempts >= maxAttempts) {
        throw new Error('Timeout generazione avatar');
      }

      console.log(`⏳ Attendo generazione... Tentativo ${attempts + 1}/${maxAttempts}`);
      
      // Attendi 10 secondi
      await new Promise(resolve => setTimeout(resolve, 10000));

      // Controlla stato
      const statusResponse = await fetch(`https://api.replicate.com/v1/predictions/${finalPrediction.id}`, {
        headers: {
          'Authorization': `Token ${REPLICATE_API_TOKEN}`,
        }
      });

      if (statusResponse.ok) {
        finalPrediction = await statusResponse.json();
        console.log(`📊 Status: ${finalPrediction.status}`);
      }

      attempts++;
    }

    if (finalPrediction.status === 'failed') {
      throw new Error(`Generazione fallita: ${finalPrediction.error}`);
    }

    if (finalPrediction.status !== 'succeeded') {
      throw new Error(`Status imprevisto: ${finalPrediction.status}`);
    }

    // Salva avatar nel database (usa il db già caricato sopra)
    const avatarData = {
      id: `waifu_${userId}_${Date.now()}`,
      userId: userId.toString(),
      predictionId: finalPrediction.id,
      imageUrls: finalPrediction.output,
      primaryUrl: finalPrediction.output[0],
      userLevel,
      prompt: replicateParams.prompt,
      style: metadata.style,
      generatedAt: new Date().toISOString(),
      cost: 0.001,
      replicateData: {
        status: finalPrediction.status,
        metrics: finalPrediction.metrics
      }
    };

    // Salva nel DB
    if (!db.waifu_avatars) {
      db.waifu_avatars = [];
    }
    db.waifu_avatars.push(avatarData);

    // Aggiorna anche l'avatar dell'utente principale
    if (!db.avatars) {
      db.avatars = [];
    }
    
    const existingIndex = db.avatars.findIndex(a => a.userId === userId.toString());
    const userAvatar = {
      id: avatarData.id,
      userId: userId.toString(),
      avatarUrl: avatarData.primaryUrl,
      avatarImageUrl: avatarData.primaryUrl,
      level: userLevel,
      customizations: { style: metadata.style },
      version: 'waifu_diffusion_v1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (existingIndex !== -1) {
      db.avatars[existingIndex] = userAvatar;
    } else {
      db.avatars.push(userAvatar);
    }

    const saved = req.app.locals.db.saveData(db);
    if (!saved) {
      throw new Error('Errore salvataggio database');
    }

    console.log('✅ Avatar Waifu generato e salvato:', avatarData.primaryUrl);

    res.json({
      success: true,
      id: finalPrediction.id,
      urls: finalPrediction.output,
      primaryUrl: finalPrediction.output[0],
      cost: 0.001,
      generationTime: finalPrediction.metrics?.predict_time || 0,
      avatar: avatarData,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore generazione Waifu avatar:', error);
    res.status(500).json({
      success: false,
      error: 'Errore generazione avatar',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/avatar/user/:userId - Ottieni avatar utente
router.get('/user/:userId', async (req, res) => {
  console.log('🎭 GET /api/avatar/user/:userId', new Date().toISOString());
  console.log('👤 UserID richiesto:', req.params.userId);
  
  try {
    const { userId } = req.params;
    const db = req.app.locals.db.getData();
    
    // Cerca avatar dell'utente nel database
    const userAvatar = (db.avatars || []).find(avatar => avatar.userId === userId);
    
    if (!userAvatar) {
      // Restituisci avatar default se non trovato
      return res.json({
        success: true,
        avatar: {
          userId,
          avatarUrl: null,
          avatarImageUrl: null,
          level: 'A1',
          customizations: {
            style: 'classic'
          },
          version: 'waifu_default',
          isDefault: true
        },
        timestamp: new Date().toISOString()
      });
    }

    console.log('✅ Avatar trovato per utente:', userId);

    res.json({
      success: true,
      avatar: userAvatar,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore caricamento avatar:', error);
    res.status(500).json({
      success: false,
      error: 'Errore caricamento avatar',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/avatar/check/:userId/:userLevel - Controlla se avatar esiste per livello
router.get('/check/:userId/:userLevel', async (req, res) => {
  console.log('🔍 GET /api/avatar/check/:userId/:userLevel', new Date().toISOString());
  
  try {
    const { userId, userLevel } = req.params;
    const db = req.app.locals.db.getData();
    
    const existingAvatar = (db.waifu_avatars || []).find(
      avatar => avatar.userId === userId.toString() && avatar.userLevel === userLevel
    );
    
    res.json({
      success: true,
      hasAvatar: !!existingAvatar,
      avatar: existingAvatar || null,
      canGenerate: !existingAvatar,
      requiredBelt: BELT_REQUIREMENTS[userLevel],
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore controllo avatar:', error);
    res.status(500).json({
      success: false,
      error: 'Errore controllo avatar',
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/avatar/stats - Statistiche generazione
router.get('/stats', async (req, res) => {
  console.log('📈 GET /api/avatar/stats', new Date().toISOString());
  
  try {
    const db = req.app.locals.db.getData();
    const waifuAvatars = db.waifu_avatars || [];
    
    // Calcola statistiche
    const stats = {
      totalGenerated: waifuAvatars.length,
      totalCost: waifuAvatars.length * 0.001,
      avgGenerationTime: 0,
      styleBreakdown: {},
      levelBreakdown: {},
      generatedToday: 0,
      generatedThisWeek: 0,
      limitEnforced: true // Nuovo: indica che il limite è attivo
    };

    const today = new Date();
    const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);

    waifuAvatars.forEach(avatar => {
      // Breakdown per stile
      const style = avatar.style || 'unknown';
      stats.styleBreakdown[style] = (stats.styleBreakdown[style] || 0) + 1;

      // Breakdown per livello
      const level = avatar.userLevel || 'unknown';
      stats.levelBreakdown[level] = (stats.levelBreakdown[level] || 0) + 1;

      // Conteggi temporali
      const generatedDate = new Date(avatar.generatedAt);
      if (generatedDate.toDateString() === today.toDateString()) {
        stats.generatedToday++;
      }
      if (generatedDate >= weekAgo) {
        stats.generatedThisWeek++;
      }

      // Tempo medio generazione
      if (avatar.replicateData?.metrics?.predict_time) {
        stats.avgGenerationTime += avatar.replicateData.metrics.predict_time;
      }
    });

    if (waifuAvatars.length > 0) {
      stats.avgGenerationTime = stats.avgGenerationTime / waifuAvatars.length;
    }

    res.json({
      success: true,
      stats,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Errore statistiche avatar:', error);
    res.status(500).json({
      success: false,
      error: 'Errore caricamento statistiche',
      timestamp: new Date().toISOString()
    });
  }
});

module.exports = router;