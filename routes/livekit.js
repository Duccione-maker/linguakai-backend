// server/routes/livekit.js
// API Routes per LiveKit + Simli Avatar

const express = require('express');
const router = express.Router();

// LiveKit Server SDK per generare token e dispatch agent
let AccessToken, AgentDispatchClient;
try {
  const livekit = require('livekit-server-sdk');
  AccessToken = livekit.AccessToken;
  AgentDispatchClient = livekit.AgentDispatchClient;
} catch (e) {
  console.warn('⚠️ livekit-server-sdk non installato. Installare con: npm install livekit-server-sdk');
}

// Configurazione LiveKit
const LIVEKIT_CONFIG = {
  apiKey: process.env.LIVEKIT_API_KEY,
  apiSecret: process.env.LIVEKIT_API_SECRET,
  url: process.env.LIVEKIT_URL || 'wss://your-server.livekit.cloud'
};

// Configurazione Simli
const SIMLI_CONFIG = {
  apiKey: process.env.REACT_APP_SIMLI_API_KEY,
  faceId: process.env.REACT_APP_SIMLI_FACE_ID || 'tmp9i8bbq7c'
};

// Verifica se LiveKit è configurato
const isLiveKitConfigured = () => {
  return LIVEKIT_CONFIG.apiKey &&
         LIVEKIT_CONFIG.apiSecret &&
         LIVEKIT_CONFIG.apiKey !== 'your_livekit_api_key';
};

// Crea client per Agent Dispatch
const getAgentDispatchClient = () => {
  if (!AgentDispatchClient || !isLiveKitConfigured()) return null;

  // Converti wss:// a https:// per l'API HTTP
  const httpUrl = LIVEKIT_CONFIG.url.replace('wss://', 'https://');

  return new AgentDispatchClient(
    httpUrl,
    LIVEKIT_CONFIG.apiKey,
    LIVEKIT_CONFIG.apiSecret
  );
};

// Dispatch agent alla room
const dispatchAgentToRoom = async (roomName) => {
  const agentClient = getAgentDispatchClient();
  if (!agentClient) {
    console.warn('⚠️ AgentDispatchClient non disponibile');
    return false;
  }

  try {
    // Crea l'agent dispatch request usando il metodo corretto
    const dispatch = await agentClient.createDispatch(roomName, 'kaito-agent', {
      metadata: JSON.stringify({ sessionType: 'kaito' })
    });
    console.log(`🤖 Agent dispatched to room: ${roomName}`, dispatch);
    return true;
  } catch (err) {
    console.error('❌ Errore dispatch agent:', err.message);
    console.error('Stack:', err.stack);
    return false;
  }
};

/**
 * POST /api/livekit/token
 * Genera un token JWT per connettersi a una room LiveKit
 */
router.post('/token', async (req, res) => {
  try {
    const { roomName, participantName, participantId } = req.body;

    if (!isLiveKitConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'LiveKit non configurato',
        message: 'Configura LIVEKIT_API_KEY e LIVEKIT_API_SECRET nel file .env'
      });
    }

    if (!AccessToken) {
      return res.status(503).json({
        success: false,
        error: 'livekit-server-sdk non installato',
        message: 'Esegui: npm install livekit-server-sdk'
      });
    }

    if (!roomName) {
      return res.status(400).json({
        success: false,
        error: 'roomName richiesto'
      });
    }

    // Genera nome partecipante se non fornito
    const identity = participantId || `user_${Date.now()}`;
    const name = participantName || 'Studente';

    // Crea token di accesso
    const token = new AccessToken(
      LIVEKIT_CONFIG.apiKey,
      LIVEKIT_CONFIG.apiSecret,
      {
        identity,
        name,
        ttl: '1h' // Token valido per 1 ora
      }
    );

    // Concedi permessi alla room
    token.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true
    });

    // toJwt() restituisce una Promise nelle versioni recenti
    const jwt = await token.toJwt();

    console.log(`✅ Token LiveKit generato per ${identity} nella room ${roomName}`);

    res.json({
      success: true,
      token: jwt,
      url: LIVEKIT_CONFIG.url,
      roomName,
      identity,
      simliConfig: {
        faceId: SIMLI_CONFIG.faceId,
        isConfigured: !!SIMLI_CONFIG.apiKey
      }
    });

  } catch (error) {
    console.error('❌ Errore generazione token LiveKit:', error);
    res.status(500).json({
      success: false,
      error: 'Errore generazione token',
      message: error.message
    });
  }
});

/**
 * POST /api/livekit/create-room
 * Crea una nuova room LiveKit per la sessione avatar
 */
router.post('/create-room', async (req, res) => {
  try {
    const { userId, sessionType = 'kaito' } = req.body;

    if (!isLiveKitConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'LiveKit non configurato'
      });
    }

    // Genera nome room univoco
    const roomName = `linguakai_${sessionType}_${userId || Date.now()}`;

    console.log(`📦 Room LiveKit creata: ${roomName}`);

    // Dispatch l'agent alla room automaticamente
    const agentDispatched = await dispatchAgentToRoom(roomName);

    res.json({
      success: true,
      roomName,
      livekitUrl: LIVEKIT_CONFIG.url,
      agentDispatched,
      expiresIn: 3600 // 1 ora
    });

  } catch (error) {
    console.error('❌ Errore creazione room LiveKit:', error);
    res.status(500).json({
      success: false,
      error: 'Errore creazione room',
      message: error.message
    });
  }
});

/**
 * GET /api/livekit/status
 * Verifica stato configurazione LiveKit
 */
router.get('/status', (req, res) => {
  res.json({
    success: true,
    livekit: {
      configured: isLiveKitConfigured(),
      url: LIVEKIT_CONFIG.url
    },
    simli: {
      configured: !!SIMLI_CONFIG.apiKey && SIMLI_CONFIG.apiKey !== 'your_simli_api_key',
      faceId: SIMLI_CONFIG.faceId
    },
    sdkInstalled: !!AccessToken
  });
});

/**
 * POST /api/livekit/start-avatar
 * Avvia il worker Python per l'avatar Simli (se disponibile)
 */
router.post('/start-avatar', async (req, res) => {
  try {
    const { roomName, userId } = req.body;

    if (!roomName) {
      return res.status(400).json({
        success: false,
        error: 'roomName richiesto'
      });
    }

    // In produzione, qui avvieresti il worker Python livekit-agents
    // Per ora, restituiamo istruzioni per il setup manuale

    console.log(`🤖 Richiesta avvio avatar per room: ${roomName}`);

    res.json({
      success: true,
      message: 'Per avviare l\'avatar, esegui il worker Python separatamente',
      instructions: {
        step1: 'cd livekit-agent',
        step2: 'python -m venv venv && source venv/bin/activate',
        step3: 'pip install livekit-agents livekit-plugins-simli livekit-plugins-openai',
        step4: `LIVEKIT_URL=${LIVEKIT_CONFIG.url} python agent.py dev`
      },
      roomName,
      simliConfig: {
        faceId: SIMLI_CONFIG.faceId
      }
    });

  } catch (error) {
    console.error('❌ Errore avvio avatar:', error);
    res.status(500).json({
      success: false,
      error: 'Errore avvio avatar',
      message: error.message
    });
  }
});

module.exports = router;
