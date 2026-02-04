/**
 * API Usage Tracker - Server-Side Service
 * Tracks all paid API usage: OpenAI, Claude, Azure, Google Translate, Simli
 */

const fs = require('fs');
const path = require('path');

class ApiUsageTracker {
  constructor() {
    this.dataPath = path.join(__dirname, '../data/api-usage.json');
    this.historyPath = path.join(__dirname, '../data/api-usage-history.json');
    this.usage = this.loadUsage();

    // Default limits and costs per API
    this.limits = {
      openai: {
        calls: 1000,
        tokens: 100000,
        costPerToken: 0.000015 // GPT-4o (~$2.50 input + $10 output / 1M)
      },
      claude: {
        calls: 500,
        tokens: 50000,
        costPerToken: 0.00001 // Claude 3.5 Sonnet (~$3 input + $15 output / 1M)
      },
      azure_speech: {
        calls: 500,
        characters: 500000,
        costPerChar: 0.000016 // Neural TTS
      },
      azure_pronunciation: {
        calls: 200,
        seconds: 3600,
        costPerSecond: 0.0017 // Pronunciation assessment
      },
      google_translate: {
        calls: 500,
        characters: 500000,
        costPerChar: 0.00002 // $20 per 1M chars
      },
      simli: {
        calls: 100,
        minutes: 60,
        costPerMinute: 0.05 // Estimated
      }
    };
  }

  loadUsage() {
    try {
      // Check if we need to reset (new day)
      const today = new Date().toISOString().split('T')[0];

      if (fs.existsSync(this.dataPath)) {
        const data = JSON.parse(fs.readFileSync(this.dataPath, 'utf8'));

        // Auto-reset if it's a new day
        if (data.date !== today) {
          this.archiveToHistory(data);
          return this.getEmptyUsage(today);
        }

        return data;
      }

      return this.getEmptyUsage(today);
    } catch (error) {
      console.error('Error loading API usage:', error);
      return this.getEmptyUsage(new Date().toISOString().split('T')[0]);
    }
  }

  getEmptyUsage(date) {
    return {
      date: date,
      openai: { calls: 0, tokens: 0, cost: 0, lastUsed: null },
      claude: { calls: 0, tokens: 0, cost: 0, lastUsed: null },
      azure_speech: { calls: 0, characters: 0, cost: 0, lastUsed: null },
      azure_pronunciation: { calls: 0, seconds: 0, cost: 0, lastUsed: null },
      google_translate: { calls: 0, characters: 0, cost: 0, lastUsed: null },
      simli: { calls: 0, minutes: 0, cost: 0, lastUsed: null }
    };
  }

  saveUsage() {
    try {
      // Ensure data directory exists
      const dataDir = path.dirname(this.dataPath);
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }

      fs.writeFileSync(this.dataPath, JSON.stringify(this.usage, null, 2));
    } catch (error) {
      console.error('Error saving API usage:', error);
    }
  }

  archiveToHistory(data) {
    try {
      let history = [];
      if (fs.existsSync(this.historyPath)) {
        history = JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
      }

      history.push(data);

      // Keep only last 30 days
      if (history.length > 30) {
        history = history.slice(-30);
      }

      fs.writeFileSync(this.historyPath, JSON.stringify(history, null, 2));
    } catch (error) {
      console.error('Error archiving API usage history:', error);
    }
  }

  // Track OpenAI usage
  trackOpenAI(endpoint, tokens, model = 'gpt-4') {
    const cost = tokens * this.limits.openai.costPerToken;
    this.usage.openai.calls++;
    this.usage.openai.tokens += tokens;
    this.usage.openai.cost += cost;
    this.usage.openai.lastUsed = new Date().toISOString();
    this.saveUsage();

    console.log(`[API Tracker] OpenAI: ${tokens} tokens, $${cost.toFixed(6)}`);
    return { tokens, cost };
  }

  // Track Claude usage
  trackClaude(endpoint, tokens, model = 'claude-sonnet') {
    const cost = tokens * this.limits.claude.costPerToken;
    this.usage.claude.calls++;
    this.usage.claude.tokens += tokens;
    this.usage.claude.cost += cost;
    this.usage.claude.lastUsed = new Date().toISOString();
    this.saveUsage();

    console.log(`[API Tracker] Claude: ${tokens} tokens, $${cost.toFixed(6)}`);
    return { tokens, cost };
  }

  // Track Azure Speech (TTS)
  trackAzureSpeech(characters) {
    const cost = characters * this.limits.azure_speech.costPerChar;
    this.usage.azure_speech.calls++;
    this.usage.azure_speech.characters += characters;
    this.usage.azure_speech.cost += cost;
    this.usage.azure_speech.lastUsed = new Date().toISOString();
    this.saveUsage();

    console.log(`[API Tracker] Azure Speech: ${characters} chars, $${cost.toFixed(6)}`);
    return { characters, cost };
  }

  // Track Azure Pronunciation Assessment
  trackAzurePronunciation(durationSeconds) {
    const cost = durationSeconds * this.limits.azure_pronunciation.costPerSecond;
    this.usage.azure_pronunciation.calls++;
    this.usage.azure_pronunciation.seconds += durationSeconds;
    this.usage.azure_pronunciation.cost += cost;
    this.usage.azure_pronunciation.lastUsed = new Date().toISOString();
    this.saveUsage();

    console.log(`[API Tracker] Azure Pronunciation: ${durationSeconds}s, $${cost.toFixed(6)}`);
    return { durationSeconds, cost };
  }

  // Track Google Translate
  trackGoogleTranslate(characters) {
    const cost = characters * this.limits.google_translate.costPerChar;
    this.usage.google_translate.calls++;
    this.usage.google_translate.characters += characters;
    this.usage.google_translate.cost += cost;
    this.usage.google_translate.lastUsed = new Date().toISOString();
    this.saveUsage();

    console.log(`[API Tracker] Google Translate: ${characters} chars, $${cost.toFixed(6)}`);
    return { characters, cost };
  }

  // Track Simli Avatar
  trackSimli(durationMinutes) {
    const cost = durationMinutes * this.limits.simli.costPerMinute;
    this.usage.simli.calls++;
    this.usage.simli.minutes += durationMinutes;
    this.usage.simli.cost += cost;
    this.usage.simli.lastUsed = new Date().toISOString();
    this.saveUsage();

    console.log(`[API Tracker] Simli: ${durationMinutes}min, $${cost.toFixed(6)}`);
    return { durationMinutes, cost };
  }

  // Get all stats with percentages
  getAllStats() {
    const today = new Date().toISOString().split('T')[0];

    // Check if we need to reset for new day
    if (this.usage.date !== today) {
      this.archiveToHistory(this.usage);
      this.usage = this.getEmptyUsage(today);
      this.saveUsage();
    }

    const totalCost =
      (this.usage.openai?.cost || 0) +
      (this.usage.claude?.cost || 0) +
      (this.usage.azure_speech?.cost || 0) +
      (this.usage.azure_pronunciation?.cost || 0) +
      (this.usage.google_translate?.cost || 0) +
      (this.usage.simli?.cost || 0);

    return {
      date: this.usage.date,
      totalCost: totalCost,
      apis: {
        openai: {
          ...this.usage.openai,
          limit: this.limits.openai.calls,
          percentUsed: (this.usage.openai.calls / this.limits.openai.calls) * 100
        },
        claude: {
          ...this.usage.claude,
          limit: this.limits.claude.calls,
          percentUsed: (this.usage.claude.calls / this.limits.claude.calls) * 100
        },
        azure_speech: {
          ...this.usage.azure_speech,
          limit: this.limits.azure_speech.calls,
          percentUsed: (this.usage.azure_speech.calls / this.limits.azure_speech.calls) * 100
        },
        azure_pronunciation: {
          ...this.usage.azure_pronunciation,
          limit: this.limits.azure_pronunciation.calls,
          percentUsed: (this.usage.azure_pronunciation.calls / this.limits.azure_pronunciation.calls) * 100
        },
        google_translate: {
          ...this.usage.google_translate,
          limit: this.limits.google_translate.calls,
          percentUsed: (this.usage.google_translate.calls / this.limits.google_translate.calls) * 100
        },
        simli: {
          ...this.usage.simli,
          limit: this.limits.simli.calls,
          percentUsed: (this.usage.simli.calls / this.limits.simli.calls) * 100
        }
      }
    };
  }

  // Reset all usage
  resetUsage() {
    const today = new Date().toISOString().split('T')[0];
    this.archiveToHistory(this.usage);
    this.usage = this.getEmptyUsage(today);
    this.saveUsage();
    return this.getAllStats();
  }

  // Get history
  getHistory() {
    try {
      if (fs.existsSync(this.historyPath)) {
        return JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
      }
      return [];
    } catch (error) {
      console.error('Error loading API usage history:', error);
      return [];
    }
  }
}

// Singleton instance
const apiTracker = new ApiUsageTracker();

module.exports = apiTracker;
