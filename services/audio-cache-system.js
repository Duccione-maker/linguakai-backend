// 🗄️ Sistema Cache Audio per Sensei Lawrence - server/services/audio-cache-system.js

const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');

class AudioCacheManager {
  constructor(options = {}) {
    this.cacheDir = path.join(__dirname, '../cache/audio');
    this.maxCacheSize = options.maxCacheSize || 50 * 1024 * 1024; // 50MB
    this.maxAge = options.maxAge || 7 * 24 * 60 * 60 * 1000; // 7 giorni
    
    this.stats = {
      hits: 0,
      misses: 0,
      totalRequests: 0,
      cacheSize: 0,
      bytesServed: 0
    };
    
    // Frasi comuni del Sensei Lawrence per pre-caching
    this.commonPhrases = [
      "Benvenuto nel dojo, giovane allievo!",
      "Eccellente! La tua disciplina cresce.",
      "Ricorda: la pratica costante porta alla perfezione.",
      "Come un vero karateka, non arrenderti mai!",
      "La pazienza è la virtù del guerriero saggio.",
      "Ogni errore è una lezione travestita.",
      "Il rispetto è la base di ogni arte marziale.",
      "Concentrazione e determinazione, sempre!",
      "Bene! Vedo progressi nel tuo allenamento.",
      "La disciplina del karate si riflette nella lingua.",
      "Forza e coraggio, la vittoria ti attende!",
      "Perfetto! Continua così, studente.",
      "Il dojo digitale ti accoglie con onore.",
      "Ricorda il motto: Parla Forte, Parla Giusto!",
      "La via del guerriero è lunga ma gratificante."
    ];

    this.init();
  }

  // 🚀 Inizializzazione cache
  async init() {
    try {
      await fs.mkdir(this.cacheDir, { recursive: true });
      await this.loadCacheStats();
      console.log('🗄️ AudioCacheManager inizializzato');
      console.log(`📊 Cache directory: ${this.cacheDir}`);
      console.log(`💾 Max size: ${(this.maxCacheSize / 1024 / 1024).toFixed(0)}MB`);
    } catch (error) {
      console.error('❌ Errore inizializzazione cache:', error);
    }
  }

  // 🔑 Genera chiave cache
  generateCacheKey(text, voiceSettings = {}) {
    const normalizedText = text.trim().toLowerCase();
    const settingsStr = JSON.stringify(voiceSettings);
    const combined = `${normalizedText}|${settingsStr}`;
    return crypto.createHash('md5').update(combined).digest('hex');
  }

  // 📁 Percorsi file
  getCacheFilePath(cacheKey) {
    return path.join(this.cacheDir, `${cacheKey}.mp3`);
  }

  getMetadataPath(cacheKey) {
    return path.join(this.cacheDir, `${cacheKey}.meta.json`);
  }

  // 🔍 Controlla se esiste in cache
  async checkCache(text, voiceSettings = {}) {
    this.stats.totalRequests++;
    
    try {
      const cacheKey = this.generateCacheKey(text, voiceSettings);
      const filePath = this.getCacheFilePath(cacheKey);
      const metaPath = this.getMetadataPath(cacheKey);

      // Controlla se i file esistono
      const [audioExists, metaExists] = await Promise.all([
        this.fileExists(filePath),
        this.fileExists(metaPath)
      ]);

      if (!audioExists || !metaExists) {
        this.stats.misses++;
        return null;
      }

      // Leggi metadata
      const metaData = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      
      // Controlla se è scaduto
      if (Date.now() - metaData.timestamp > this.maxAge) {
        console.log('🗑️ Cache scaduta, rimuovo:', cacheKey);
        await this.removeFromCache(cacheKey);
        this.stats.misses++;
        return null;
      }

      // Leggi audio data
      const audioBuffer = await fs.readFile(filePath);
      const audioBase64 = audioBuffer.toString('base64');

      console.log('✅ Cache HIT:', text.substring(0, 50) + '...');
      this.stats.hits++;
      this.stats.bytesServed += audioBuffer.length;

      return {
        audioData: audioBase64,
        audioFormat: 'mp3',
        cached: true,
        cacheKey: cacheKey,
        timestamp: metaData.timestamp
      };

    } catch (error) {
      console.error('❌ Errore controllo cache:', error);
      this.stats.misses++;
      return null;
    }
  }

  // 💾 Salva in cache
  async saveToCache(text, audioData, voiceSettings = {}) {
    try {
      const cacheKey = this.generateCacheKey(text, voiceSettings);
      const filePath = this.getCacheFilePath(cacheKey);
      const metaPath = this.getMetadataPath(cacheKey);

      // Converte base64 in buffer
      const audioBuffer = Buffer.from(audioData, 'base64');

      // Controlla spazio disponibile
      await this.ensureCacheSpace(audioBuffer.length);

      // Salva audio
      await fs.writeFile(filePath, audioBuffer);

      // Salva metadata
      const metadata = {
        text: text,
        voiceSettings: voiceSettings,
        timestamp: Date.now(),
        size: audioBuffer.length
      };

      await fs.writeFile(metaPath, JSON.stringify(metadata, null, 2));

      this.stats.cacheSize += audioBuffer.length;
      console.log('💾 Salvato in cache:', text.substring(0, 50) + '...');

    } catch (error) {
      console.error('❌ Errore salvataggio cache:', error);
    }
  }

  // 🧹 Gestione spazio cache
  async ensureCacheSpace(requiredBytes) {
    if (this.stats.cacheSize + requiredBytes <= this.maxCacheSize) {
      return; // Spazio sufficiente
    }

    console.log('🧹 Pulizia cache necessaria...');

    try {
      const files = await fs.readdir(this.cacheDir);
      const metaFiles = files.filter(f => f.endsWith('.meta.json'));
      
      const fileStats = [];
      
      for (const metaFile of metaFiles) {
        try {
          const metaPath = path.join(this.cacheDir, metaFile);
          const metadata = JSON.parse(await fs.readFile(metaPath, 'utf8'));
          
          fileStats.push({
            cacheKey: metaFile.replace('.meta.json', ''),
            lastAccess: metadata.timestamp,
            size: metadata.size
          });
        } catch (error) {
          console.warn('⚠️ Errore lettura metadata:', metaFile);
        }
      }

      // Ordina per ultimo accesso (LRU)
      fileStats.sort((a, b) => a.lastAccess - b.lastAccess);

      // Rimuovi file più vecchi fino ad avere spazio
      let freedSpace = 0;
      for (const file of fileStats) {
        if (this.stats.cacheSize - freedSpace + requiredBytes <= this.maxCacheSize) {
          break;
        }

        await this.removeFromCache(file.cacheKey);
        freedSpace += file.size;
        console.log('🗑️ Rimosso da cache:', file.cacheKey);
      }

    } catch (error) {
      console.error('❌ Errore pulizia cache:', error);
    }
  }

  // 🗑️ Rimuovi da cache
  async removeFromCache(cacheKey) {
    try {
      const filePath = this.getCacheFilePath(cacheKey);
      const metaPath = this.getMetadataPath(cacheKey);

      const [audioExists, metaExists] = await Promise.all([
        this.fileExists(filePath),
        this.fileExists(metaPath)
      ]);

      if (metaExists) {
        const metadata = JSON.parse(await fs.readFile(metaPath, 'utf8'));
        this.stats.cacheSize -= metadata.size;
      }

      if (audioExists) await fs.unlink(filePath);
      if (metaExists) await fs.unlink(metaPath);

    } catch (error) {
      console.error('❌ Errore rimozione cache:', error);
    }
  }

  // 📊 Carica statistiche cache
  async loadCacheStats() {
    try {
      const files = await fs.readdir(this.cacheDir);
      const metaFiles = files.filter(f => f.endsWith('.meta.json'));
      
      let totalSize = 0;
      for (const metaFile of metaFiles) {
        try {
          const metaPath = path.join(this.cacheDir, metaFile);
          const metadata = JSON.parse(await fs.readFile(metaPath, 'utf8'));
          totalSize += metadata.size || 0;
        } catch (error) {
          console.warn('⚠️ Metadata corrotto:', metaFile);
        }
      }
      
      this.stats.cacheSize = totalSize;
      console.log(`📊 Cache caricata: ${metaFiles.length} files, ${(totalSize / 1024 / 1024).toFixed(2)}MB`);
      
    } catch (error) {
      console.error('❌ Errore caricamento statistiche:', error);
      // Se la cartella non esiste, inizializza con stats vuote
      this.stats.cacheSize = 0;
    }
  }

  // 📊 Ottieni statistiche
  getStats() {
    const hitRate = this.stats.totalRequests > 0 
      ? ((this.stats.hits / this.stats.totalRequests) * 100).toFixed(2) 
      : 0;

    return {
      ...this.stats,
      hitRate: hitRate + '%',
      cacheSizeMB: (this.stats.cacheSize / 1024 / 1024).toFixed(2),
      maxSizeMB: (this.maxCacheSize / 1024 / 1024).toFixed(0),
      bytesServedMB: (this.stats.bytesServed / 1024 / 1024).toFixed(2)
    };
  }

  // 🛠️ Utility functions
  async fileExists(filePath) {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}

module.exports = {
  AudioCacheManager
};