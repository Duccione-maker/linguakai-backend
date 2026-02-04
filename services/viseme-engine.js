// 🎭 Viseme Engine Backend per Sensei Lawrence - server/services/viseme-engine.js

class VisemeEngine {
  constructor() {
    // Mapping fonem italiani → visemi (basato su standard MPEG-4)
    this.phonemeToViseme = {
      // VOCALI
      'a': 2,  // bocca aperta
      'e': 3,  // bocca semi-aperta
      'i': 4,  // bocca chiusa, sorriso
      'o': 8,  // bocca rotonda
      'u': 7,  // bocca molto rotonda
      
      // CONSONANTI LABIALI
      'p': 21, // labbra chiuse
      'b': 21, // labbra chiuse
      'm': 21, // labbra chiuse
      
      // CONSONANTI LABIODENTALI
      'f': 18, // denti su labbro inferiore
      'v': 18, // denti su labbro inferiore
      
      // CONSONANTI DENTALI/ALVEOLARI
      't': 19, // lingua sui denti
      'd': 19, // lingua sui denti
      'n': 19, // lingua sui denti
      'l': 14, // lingua rilassata
      'r': 13, // lingua vibrata
      's': 15, // lingua stretta
      'z': 15, // lingua stretta
      
      // CONSONANTI PALATALI
      'c': 16, // lingua alzata (ci, ce)
      'g': 16, // lingua alzata (gi, ge)
      'sc': 15, // lingua stretta (sci)
      'gn': 19, // lingua sui denti (gn)
      'gl': 14, // lingua laterale (gli)
      
      // CONSONANTI VELARI
      'k': 20, // lingua indietro (ca, co, cu)
      'gh': 20, // lingua indietro (ga, go, gu)
      
      // CONSONANTI SPECIALI
      'h': 12, // aspirazione
      'silence': 0, // silenzio
      'pause': 0   // pausa
    };

    // Parole italiane comuni con mapping fonetico semplificato
    this.italianPhonetics = {
      // Saluti comuni
      'ciao': ['c', 'a', 'o'],
      'salve': ['s', 'a', 'l', 'v', 'e'],
      'buongiorno': ['b', 'u', 'o', 'n', 'g', 'i', 'o', 'r', 'n', 'o'],
      'buonasera': ['b', 'u', 'o', 'n', 'a', 's', 'e', 'r', 'a'],
      
      // Frasi Sensei Lawrence
      'grazie': ['g', 'r', 'a', 't', 's', 'i', 'e'],
      'prego': ['p', 'r', 'e', 'g', 'o'],
      'bene': ['b', 'e', 'n', 'e'],
      'molto': ['m', 'o', 'l', 't', 'o'],
      'sensei': ['s', 'e', 'n', 's', 'e', 'i'],
      'karate': ['k', 'a', 'r', 'a', 't', 'e'],
      'disciplina': ['d', 'i', 's', 'c', 'i', 'p', 'l', 'i', 'n', 'a'],
      'allenamento': ['a', 'l', 'l', 'e', 'n', 'a', 'm', 'e', 'n', 't', 'o'],
      'pratica': ['p', 'r', 'a', 't', 'i', 'k', 'a'],
      'coraggio': ['k', 'o', 'r', 'a', 'g', 'g', 'i', 'o'],
      'guerriero': ['g', 'u', 'e', 'r', 'r', 'i', 'e', 'r', 'o'],
      'dojo': ['d', 'o', 'g', 'o'],
      
      // Grammatica italiana
      'complemento': ['k', 'o', 'm', 'p', 'l', 'e', 'm', 'e', 'n', 't', 'o'],
      'oggetto': ['o', 'g', 'g', 'e', 't', 't', 'o'],
      'soggetto': ['s', 'o', 'g', 'g', 'e', 't', 't', 'o'],
      'verbo': ['v', 'e', 'r', 'b', 'o'],
      'predicato': ['p', 'r', 'e', 'd', 'i', 'k', 'a', 't', 'o']
    };

    // Durata media per ogni visema (in millisecondi)
    this.visemeDurations = {
      0: 100,   // silenzio
      2: 150,   // a
      3: 120,   // e
      4: 100,   // i
      7: 130,   // u
      8: 140,   // o
      12: 80,   // h
      13: 120,  // r
      14: 110,  // l
      15: 100,  // s/z
      16: 120,  // c/g palatali
      18: 90,   // f/v
      19: 100,  // t/d/n
      20: 110,  // k/g velari
      21: 120   // p/b/m
    };
  }

  // 🎯 Genera sequenza visemi da testo italiano
  generateVisemeSequence(text) {
    console.log('🎭 Generando visemi per:', text.substring(0, 50) + '...');
    
    const words = this.preprocessText(text);
    const visemeSequence = [];
    let currentTime = 0;

    for (const word of words) {
      if (word === 'PAUSE') {
        // Pausa tra frasi
        visemeSequence.push({
          viseme: 0,
          timestamp: currentTime,
          duration: 300,
          phoneme: 'pause',
          word: 'PAUSE'
        });
        currentTime += 300;
        continue;
      }

      const phonemes = this.getPhonemes(word);
      
      for (const phoneme of phonemes) {
        const viseme = this.phonemeToViseme[phoneme] || 0;
        const duration = this.visemeDurations[viseme] || 100;

        visemeSequence.push({
          viseme: viseme,
          timestamp: currentTime,
          duration: duration,
          phoneme: phoneme,
          word: word
        });

        currentTime += duration;
      }

      // Piccola pausa tra parole (50ms)
      visemeSequence.push({
        viseme: 0,
        timestamp: currentTime,
        duration: 50,
        phoneme: 'silence',
        word: 'WORD_BREAK'
      });
      currentTime += 50;
    }

    console.log(`✅ Sequenza visemi generata: ${visemeSequence.length} frames, durata ${currentTime}ms`);
    return {
      sequence: visemeSequence,
      totalDuration: currentTime,
      wordCount: words.filter(w => w !== 'PAUSE').length
    };
  }

  // 🔧 Pre-processa il testo
  preprocessText(text) {
    return text
      .toLowerCase()
      .replace(/[🥋🏯⭐💪🔥]/g, '') // rimuovi emoji
      .replace(/[.,!?;:]/g, ' PAUSE ') // sostituisci punteggiatura con pause
      .replace(/\s+/g, ' ') // normalizza spazi
      .trim()
      .split(' ')
      .filter(word => word.length > 0);
  }

  // 🔤 Ottieni fonemi per una parola
  getPhonemes(word) {
    // Prima controlla se è nel dizionario fonetico
    if (this.italianPhonetics[word]) {
      return this.italianPhonetics[word];
    }

    // Altrimenti usa regole fonetiche italiane semplificate
    return this.applyItalianPhoneticRules(word);
  }

  // 📝 Applica regole fonetiche italiane
  applyItalianPhoneticRules(word) {
    const phonemes = [];
    const letters = word.split('');

    for (let i = 0; i < letters.length; i++) {
      const letter = letters[i];
      const nextLetter = letters[i + 1];
      const prevLetter = letters[i - 1];

      // Gestisci digrammi e trigrammi
      if (letter === 'c') {
        if (nextLetter === 'h') {
          phonemes.push('k');
          i++; // salta la h
        } else if (nextLetter === 'i' || nextLetter === 'e') {
          phonemes.push('c'); // ci, ce = palatale
        } else {
          phonemes.push('k'); // ca, co, cu = velare
        }
      } else if (letter === 'g') {
        if (nextLetter === 'h') {
          phonemes.push('gh');
          i++; // salta la h
        } else if (nextLetter === 'n') {
          phonemes.push('gn');
          i++; // salta la n
        } else if (nextLetter === 'l' && letters[i + 2] === 'i') {
          phonemes.push('gl');
          i += 2; // salta li
        } else if (nextLetter === 'i' || nextLetter === 'e') {
          phonemes.push('g'); // gi, ge = palatale
        } else {
          phonemes.push('gh'); // ga, go, gu = velare
        }
      } else if (letter === 's') {
        if (nextLetter === 'c' && (letters[i + 2] === 'i' || letters[i + 2] === 'e')) {
          phonemes.push('sc');
          i += 2; // salta ci/ce
        } else {
          phonemes.push('s');
        }
      } else if (this.phonemeToViseme[letter]) {
        phonemes.push(letter);
      }
    }

    return phonemes.length > 0 ? phonemes : [word.charAt(0)]; // fallback
  }

  // 📊 Analizza durata stimata per sincronizzazione
  estimateAudioDuration(text) {
    const sequence = this.generateVisemeSequence(text);
    return sequence.totalDuration;
  }

  // 🎯 Genera visemi ottimizzati per Azure TTS timing
  generateAzureOptimizedVisemes(text, estimatedAudioDuration = null) {
    const baseSequence = this.generateVisemeSequence(text);
    
    if (!estimatedAudioDuration) {
      // Usa durata stimata
      return baseSequence;
    }

    // Scala i timing per matchare la durata audio Azure
    const scaleFactor = estimatedAudioDuration / baseSequence.totalDuration;
    
    const scaledSequence = baseSequence.sequence.map(frame => ({
      ...frame,
      timestamp: Math.round(frame.timestamp * scaleFactor),
      duration: Math.round(frame.duration * scaleFactor)
    }));

    console.log(`🎯 Visemi scalati: fattore ${scaleFactor.toFixed(2)}, durata ${estimatedAudioDuration}ms`);
    
    return {
      sequence: scaledSequence,
      totalDuration: estimatedAudioDuration,
      scaleFactor: scaleFactor,
      wordCount: baseSequence.wordCount
    };
  }
}

module.exports = {
  VisemeEngine
};