/**
 * NLPEngine.js — custom, browser-native NLP pipeline (no external libraries).
 * normalise → tokenise → concept tagging (lexicon, Kiswahili morphology, English stemming,
 * Levenshtein spell-correction) → NER → negation scope → chunking/dependency approximation
 * → keywords → TF-IDF + n-gram + phrase intent scoring → cue-based fact extraction.
 * All linguistic data comes from knowledge/intents.json.
 */

const QUESTION_WORDS = new Set(['what', 'when', 'how', 'why', 'which', 'who', 'where', 'nini', 'lini', 'vipi', 'wapi', 'gani']);
const PREPOSITIONS = new Set(['for', 'in', 'on', 'at', 'of', 'from', 'to', 'with', 'about', 'by', 'within', 'before', 'after', 'during', 'until', 'into', 'kwa', 'katika', 'kutoka', 'ya', 'wa', 'la', 'za', 'baada', 'kabla']);
const PRONOUNS = new Set(['i', 'me', 'my', 'we', 'us', 'our', 'you', 'your', 'he', 'she', 'they', 'them', 'mimi', 'wewe', 'yeye', 'sisi', 'wao', 'im', 'ive']);
const MODALS = new Set(['can', 'could', 'may', 'might', 'must', 'should', 'shall', 'will', 'would']);
const WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, an: 1, moja: 1, mmoja: 1, mbili: 2, tatu: 3, nne: 4, tano: 5 };
const CODE_STRIP_RE = /\b[a-z]{3,4}\s?-?\s?\d{3}\b/g;
const NEGATION_WINDOW = 4;
const INTENT_UNKNOWN_THRESHOLD = 0.22;
const AMBIGUITY_MARGIN = 0.06;
const EXAM_TYPE_CONCEPTS = { supplementary: 'supplementary', special: 'special', retake: 'retake', carryover: 'retake' };

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toNumber = (raw) => WORD_NUMBERS[String(raw).toLowerCase()] ?? Number(raw);
const round2 = (n) => Math.round(n * 100) / 100;

/** "com316", "COM-316", "com 316" → "COM 316". */
export function normaliseCourseCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/\s+/g, '').replace(/^([A-Z]+)-?(\d+)$/, '$1 $2');
}

/** Levenshtein edit distance with early exit once maxDistance is exceeded. */
export function levenshtein(a, b, maxDistance = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    previous = current;
  }
  return previous[b.length];
}

/** Light suffix-stripping English stemmer (plural, -ing, -ed, -ly). */
export function stemEnglish(word) {
  if (word.length <= 3 || /\d/.test(word)) return word;
  let w = word;
  if (/ies$/.test(w) && w.length > 4) w = w.replace(/ies$/, 'y');
  else if (/sses$/.test(w)) w = w.replace(/sses$/, 'ss');
  else if (/[^su]s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
  if (/ing$/.test(w) && w.length > 5) w = w.slice(0, -3);
  else if (/ed$/.test(w) && w.length > 4) w = w.slice(0, -2);
  else if (/ly$/.test(w) && w.length > 4) w = w.slice(0, -2);
  if (/([b-df-hj-np-tv-z])\1$/.test(w) && w.length > 3 && !/(ss|ll)$/.test(w)) w = w.slice(0, -1);
  return w;
}

/** Cosine similarity between two sparse term→weight Maps. */
export function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (const [term, weight] of a) {
    normA += weight * weight;
    const other = b.get(term);
    if (other) dot += weight * other;
  }
  for (const weight of b.values()) normB += weight * weight;
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

export class NLPEngine {
  constructor(intentsData = {}, coursesData = { courses: [] }) {
    this.config = intentsData || {};
    this.loadWarnings = [];
    if (!Array.isArray(this.config.intents)) this.loadWarnings.push('intents.json missing or has no "intents" array: intent classification disabled.');

    const stop = this.config.stopWords || {};
    this.englishStopWords = new Set(stop.en || []);
    this.swahiliStopWords = new Set(stop.sw || []);
    this.stopWords = new Set([...this.englishStopWords, ...this.swahiliStopWords]);
    this.neverStop = new Set(this.config.neverStop || []);
    const negation = this.config.negationCues || {};
    this.negationCues = new Set([...(negation.en || []), ...(negation.sw || []), 'bado']);
    this.abbreviations = this.config.abbreviations || {};
    this.verbConcepts = new Set(this.config.verbConcepts || []);

    this.courses = Array.isArray(coursesData?.courses) ? coursesData.courses : [];
    this.coursesByCode = new Map(this.courses.map((c) => [normaliseCourseCode(c.code), c]));
    this.coursePrefixes = new Set(this.courses.map((c) => normaliseCourseCode(c.code).split(' ')[0]));

    this._buildLexicon();
    this._buildIntentIndex();
  }

  // ------------------------------------------------------------------ setup

  _buildLexicon() {
    this.wordIndex = new Map();
    this.stemIndex = new Map();
    this.vocabulary = [];
    for (const entry of this.config.lexicon || []) {
      for (const lang of ['en', 'sw', 'sheng']) {
        for (const raw of entry[lang] || []) {
          const word = raw.toLowerCase();
          if (!this.wordIndex.has(word)) this.wordIndex.set(word, []);
          this.wordIndex.get(word).push({ concept: entry.concept, lang });
          this.vocabulary.push(word);
          if (lang === 'en') {
            const stem = stemEnglish(word);
            if (!this.stemIndex.has(stem)) this.stemIndex.set(stem, { concept: entry.concept, lang });
          }
        }
      }
    }
  }

  _buildIntentIndex() {
    const intents = this.config.intents || [];
    const documents = intents.map((intent) => {
      const texts = [intent.label, ...(intent.phrases || []), ...Object.values(intent.examples || {}).flat()].filter(Boolean);
      const counts = new Map();
      const push = (f) => counts.set(f, (counts.get(f) || 0) + 1);
      texts.forEach((text) => this.featuresOf(text).all.forEach(push));
      (intent.keywords || []).forEach((k) => { for (let i = 0; i < 3; i++) push(`c:${k}`); });
      const phrases = (intent.phrases || []).map((phrase) => ({
        text: phrase,
        normalized: this.normalize(phrase),
        features: new Set(this.featuresOf(phrase).unigrams),
      }));
      return { intent, counts, phrases };
    });
    const df = new Map();
    documents.forEach((d) => { for (const f of d.counts.keys()) df.set(f, (df.get(f) || 0) + 1); });
    const total = documents.length;
    this.idf = new Map();
    for (const [f, n] of df) this.idf.set(f, Math.log((total + 1) / (n + 1)) + 1);
    this.defaultIdf = Math.log(total + 1) + 1;
    this.intentIndex = documents.map((d) => ({
      id: d.intent.id,
      label: d.intent.label,
      keywords: d.intent.keywords || [],
      requiredEntities: d.intent.requiredEntities || [],
      entityBoosts: d.intent.entityBoosts || {},
      phrases: d.phrases,
      vector: this._weights(d.counts),
    }));
  }

  _weights(counts) {
    const vector = new Map();
    for (const [term, count] of counts) vector.set(term, (1 + Math.log(count)) * (this.idf.get(term) ?? this.defaultIdf));
    return vector;
  }

  getSupportedIntents() {
    return (this.config.intents || []).map((i) => ({ id: i.id, label: i.label, examples: i.examples || {}, requiredEntities: i.requiredEntities || [] }));
  }

  // ------------------------------------------------- 1. text normalisation

  normalize(text) {
    let t = String(text ?? '').normalize('NFKC').toLowerCase();
    t = t.replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/[\u201c\u201d]/g, '"');
    t = t.replace(/(\p{L})'(\p{L})/gu, '$1$2');
    t = t.replace(/(\p{L})\1{2,}/gu, '$1$1');
    t = t.replace(/\bpre[- ]?requisite(s?)\b/g, 'prerequisite$1').replace(/\bpre[- ]?req(s?)\b/g, 'prereq$1');
    for (const [from, to] of Object.entries(this.config.phraseReplacements || {})) {
      t = t.replace(new RegExp(`\\b${escapeRegExp(from)}\\b`, 'g'), to);
    }
    t = t.replace(/\p{L}+/gu, (word) => (Object.hasOwn(this.abbreviations, word) ? this.abbreviations[word] : word));
    return t.replace(/\s+/g, ' ').trim();
  }

  // ------------------------------------------------------ 2. tokenisation

  tokenize(normalizedText) {
    const tokens = [];
    const pattern = /(\d+(?:\.\d+)?%?)|(\p{L}+)|([.?!;])/gu;
    let sentence = 0;
    let match;
    while ((match = pattern.exec(normalizedText)) !== null) {
      if (match[3]) { sentence++; continue; }
      const text = match[1] || match[2];
      tokens.push({ index: tokens.length, text, start: match.index, end: match.index + text.length, sentence, isNumber: Boolean(match[1]) });
    }
    return tokens;
  }

  // ---------------- 3-4. concept tagging, stop words, stemming, spell tolerance

  _annotate(tokens) {
    return tokens.map((token) => {
      const t = { ...token, lang: 'unk', concepts: [], stem: token.text, pos: 'UNK', isStopWord: false, negated: false, corrected: null, morphology: null, recognised: false };
      if (token.isNumber) { t.lang = 'num'; t.pos = 'NUM'; t.recognised = true; return t; }
      this._assignConcepts(t);
      t.isStopWord = this.stopWords.has(t.text) && !this.neverStop.has(t.text) && t.concepts.length === 0;
      if (t.isStopWord) t.lang = this.swahiliStopWords.has(t.text) && !this.englishStopWords.has(t.text) ? 'sw' : 'en';
      t.pos = this._tagPartOfSpeech(t);
      t.recognised = t.pos !== 'UNK';
      return t;
    });
  }

  _assignConcepts(token) {
    const word = token.text;
    const direct = this.wordIndex.get(word);
    if (direct) {
      token.concepts = [...new Set(direct.map((d) => d.concept))];
      token.lang = direct[0].lang;
      token.stem = direct[0].lang === 'en' ? stemEnglish(word) : word;
      return;
    }
    if (this.stopWords.has(word) || this.neverStop.has(word) || QUESTION_WORDS.has(word) || this.negationCues.has(word)) return;
    const morphology = this.stemSwahili(word);
    if (morphology) {
      Object.assign(token, { concepts: [morphology.concept], lang: 'sw', stem: morphology.root, morphology, negated: morphology.negated });
      return;
    }
    const stem = stemEnglish(word);
    token.stem = stem;
    const viaStem = this.stemIndex.get(stem);
    if (viaStem) { token.concepts = [viaStem.concept]; token.lang = 'en'; return; }
    const fuzzy = this._fuzzyMatch(word);
    if (fuzzy) {
      const entries = this.wordIndex.get(fuzzy.word);
      token.concepts = [...new Set(entries.map((e) => e.concept))];
      token.lang = entries[0].lang;
      token.corrected = { from: word, to: fuzzy.word, distance: fuzzy.distance };
      token.stem = fuzzy.word;
    }
  }

  /** Spell tolerance: nearest lexicon word within a length-dependent edit distance. */
  _fuzzyMatch(word) {
    if (word.length < 5) return null;
    const maxDistance = word.length <= 7 ? 1 : 2;
    let best = null;
    for (const candidate of this.vocabulary) {
      if (candidate.length < 5 || candidate[0] !== word[0] || Math.abs(candidate.length - word.length) > maxDistance) continue;
      const distance = levenshtein(word, candidate, maxDistance);
      if (distance <= maxDistance && (!best || distance < best.distance)) best = { word: candidate, distance };
    }
    return best;
  }

  /**
   * Kiswahili verb morphology: [subject prefix][tense][relative][root].
   * "nimefeli" = ni + me + feli (fail); "sijalipa" = si + ja + lipa (negated: not paid).
   */
  stemSwahili(word) {
    const sw = this.config.swahili || {};
    const roots = sw.verbRoots || {};
    if (word.length < 4 || !Object.keys(roots).length) return null;
    const lookup = (root) => {
      if (!root || root.length < 3) return null;
      if (Object.hasOwn(roots, root)) return { root, concept: roots[root] };
      if (root.endsWith('e') && Object.hasOwn(roots, `${root.slice(0, -1)}a`)) return { root: `${root.slice(0, -1)}a`, concept: roots[`${root.slice(0, -1)}a`] };
      if (root.endsWith('wa') && Object.hasOwn(roots, root.slice(0, -2))) return { root: root.slice(0, -2), concept: roots[root.slice(0, -2)] };
      return null;
    };
    if (word.startsWith('ku')) {
      const hit = lookup(word.slice(2));
      if (hit) return { ...hit, negated: false, prefix: 'ku', tense: null, relative: null, form: 'infinitive' };
    }
    const negativePrefixes = new Set(sw.negativeSubjectPrefixes || []);
    const prefixes = [...(sw.subjectPrefixes || [])].sort((a, b) => b.length - a.length);
    const tenses = [...(sw.tenseMarkers || []), ''].sort((a, b) => b.length - a.length);
    const relatives = ['lo', 'yo', 'cho', 'vyo', 'ye', 'o', ''];
    for (const prefix of prefixes) {
      if (!word.startsWith(prefix)) continue;
      const afterPrefix = word.slice(prefix.length);
      for (const tense of tenses) {
        if (tense && !afterPrefix.startsWith(tense)) continue;
        const afterTense = afterPrefix.slice(tense.length);
        for (const relative of relatives) {
          if (relative && !afterTense.startsWith(relative)) continue;
          const hit = lookup(afterTense.slice(relative.length));
          if (hit) return { ...hit, negated: negativePrefixes.has(prefix), prefix, tense: tense || null, relative: relative || null, form: 'finite' };
        }
      }
    }
    return null;
  }

  _tagPartOfSpeech(t) {
    const w = t.text;
    if (this.negationCues.has(w)) return 'NEG';
    if (QUESTION_WORDS.has(w)) return 'WH';
    if (MODALS.has(w) || t.concepts.includes('allow')) return 'MODAL';
    if (PREPOSITIONS.has(w)) return 'PREP';
    if (PRONOUNS.has(w)) return 'PRON';
    if (t.concepts.some((c) => this.verbConcepts.has(c))) return 'VERB';
    if (t.concepts.length) return 'NOUN';
    if (t.isStopWord) return 'STOP';
    return 'UNK';
  }

  detectLanguage(tokens) {
    const scores = { en: 0, sw: 0, sheng: 0 };
    tokens.forEach((t) => { if (scores[t.lang] !== undefined) scores[t.lang]++; });
    const total = scores.en + scores.sw + scores.sheng;
    if (!total) return { primary: 'unknown', scores, languages: [], codeSwitched: false };
    const languages = Object.keys(scores).filter((k) => scores[k] > 0).sort((a, b) => scores[b] - scores[a]);
    return { primary: languages[0], scores, languages, codeSwitched: scores.en > 0 && scores.sw + scores.sheng > 0 };
  }

  // ------------------------------------------- 7. named entity recognition

  extractEntities(text) {
    const entities = [];
    const reserved = [];
    const overlaps = (s, e) => reserved.some((r) => s < r.end && e > r.start);
    const reserve = (s, e) => reserved.push({ start: s, end: e });
    const add = (type, value, raw, start, end, confidence = 0.9, extra = {}) => entities.push({ type, value, text: raw, start, end, confidence, ...extra });

    // Course codes: COM 316, com316, Com-316
    for (const m of text.matchAll(/\b([a-z]{3,4})\s?-?\s?(\d{3})\b/g)) {
      const prefix = m[1];
      const code = `${prefix.toUpperCase()} ${m[2]}`;
      const known = this.coursesByCode.has(code);
      const prefixKnown = this.coursePrefixes.has(prefix.toUpperCase());
      const looksLikeWord = this.wordIndex.has(prefix) || this.stopWords.has(prefix) || this.neverStop.has(prefix) || ['gpa', 'pct', 'sem'].includes(prefix);
      if (!known && !prefixKnown && looksLikeWord) continue;
      add('courseCode', code, m[0], m.index, m.index + m[0].length, known ? 1 : prefixKnown ? 0.8 : 0.5, { inCatalogue: known });
      reserve(m.index, m.index + m[0].length);
    }
    // Course names / aliases ("expert systems" → COM 316)
    for (const course of this.courses) {
      const code = normaliseCourseCode(course.code);
      if (entities.some((e) => e.type === 'courseCode' && e.value === code)) continue;
      const labels = [[course.name.toLowerCase(), 0.9, 'name'], ...(course.aliases || []).map((a) => [a.toLowerCase(), 0.7, 'alias'])];
      for (const [label, confidence, via] of labels) {
        const match = new RegExp(`\\b${escapeRegExp(label)}\\b`).exec(text);
        if (match && !overlaps(match.index, match.index + label.length)) {
          add('courseCode', code, match[0], match.index, match.index + label.length, confidence, { inCatalogue: true, via });
          reserve(match.index, match.index + label.length);
          break;
        }
      }
    }
    // GPA
    const gpaPatterns = [
      /\b(?:gpa|wastani(?:\s+wangu)?)\s*(?:of|is|was|at|=|:|ni|ya|yangu)?\s*(\d(?:\.\d{1,2})?)(?!\d)/g,
      /(\d(?:\.\d{1,2})?)\s*(?:gpa|point average)\b/g,
    ];
    for (const pattern of gpaPatterns) {
      for (const m of text.matchAll(pattern)) {
        const value = Number(m[1]);
        if (value > 5 || overlaps(m.index, m.index + m[0].length)) continue;
        add('gpa', value, m[0], m.index, m.index + m[0].length, 0.95);
        reserve(m.index, m.index + m[0].length);
      }
    }
    // Share of programme credits ("50% of my credits")
    for (const m of text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)\s*of\s*(?:my\s+|the\s+|all\s+)?(?:credits?|programme|program|units?|courses?)/g)) {
      add('creditShare', Number(m[1]), m[0], m.index, m.index + m[0].length, 0.85);
      reserve(m.index, m.index + m[0].length);
    }
    // Marks
    const markPatterns = [
      /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|pct|asilimia)/g,
      /\b(?:mark|marks|score|scored|got|alama|obtained|pata|nimepata|nilipata|umepata|alipata)\s+(?:of\s+|is\s+|was\s+|a\s+|alama\s+)?(\d{1,3}(?:\.\d+)?)(?![\d.])(?!\s*(?:credit|cu|unit|semester|sem|year|day|week|month|muhula|mwaka|siku|wiki|mwezi|gpa))/g,
    ];
    for (const pattern of markPatterns) {
      for (const m of text.matchAll(pattern)) {
        const value = Number(m[1]);
        if (value > 100 || overlaps(m.index, m.index + m[0].length)) continue;
        add('mark', value, m[0], m.index, m.index + m[0].length, 0.9, { unit: '%' });
        reserve(m.index, m.index + m[0].length);
      }
    }
    // Relative dates → days ago
    const dayPatterns = [
      { re: /\b(\d+|one|two|three|a)\s*(days?|weeks?|siku|wiki)\s*(?:ago|zilizopita|iliyopita)\b/g, fn: (m) => toNumber(m[1]) * (/^(week|wiki)/.test(m[2]) ? 7 : 1) },
      { re: /\b(siku|wiki)\s*(\d+|moja|mbili|tatu)\s*(?:zilizopita|iliyopita)\b/g, fn: (m) => toNumber(m[2]) * (m[1] === 'wiki' ? 7 : 1) },
      { re: /\blast\s+week\b|\bwiki\s+(?:iliyopita|jana)\b/g, fn: () => 7 },
      { re: /\blast\s+month\b|\bmwezi\s+(?:uliopita|jana)\b/g, fn: () => 30 },
      { re: /\b(?:yesterday|jana)\b/g, fn: () => 1 },
      { re: /\b(?:today|leo)\b/g, fn: () => 0 },
    ];
    for (const { re, fn } of dayPatterns) {
      for (const m of text.matchAll(re)) {
        if (overlaps(m.index, m.index + m[0].length)) continue;
        add('daysAgo', fn(m), m[0], m.index, m.index + m[0].length, 0.9);
        reserve(m.index, m.index + m[0].length);
      }
    }
    for (const m of text.matchAll(/\b(\d+)\s*(?:years?|miaka|mwaka)\s*(?:ago|iliyopita)\b/g)) {
      add('yearsAgo', Number(m[1]), m[0], m.index, m.index + m[0].length, 0.85);
      reserve(m.index, m.index + m[0].length);
    }
    // Attempt number
    const attemptPatterns = [
      { re: /\b(?:first|1st)\s*(?:attempt|time|sitting)\b|\bmara\s*ya\s*kwanza\b/g, value: 1 },
      { re: /\b(?:second|2nd)\s*(?:attempt|time|sitting)\b|\bmara\s*ya\s*pili\b|\btwice\b|\bmara\s*mbili\b/g, value: 2 },
      { re: /\b(?:third|3rd)\s*(?:attempt|time)\b|\bmara\s*ya\s*tatu\b/g, value: 3 },
    ];
    for (const { re, value } of attemptPatterns) for (const m of text.matchAll(re)) add('attempt', value, m[0], m.index, m.index + m[0].length, 0.85);
    // Durations → semesters
    const toSemesters = (amount, unit) => (/^(year|miaka|mwaka)/.test(unit) ? amount * 2 : /^(month|miezi|mwezi)/.test(unit) ? Math.max(1, Math.ceil(amount / 6)) : amount);
    const durationPatterns = [
      /(?<!\b(?:year|semester|sem|term)\s)\b(\d+|one|two|three|four|five|a|an|moja|mmoja|mbili|tatu|nne)\s+(semesters?|sems?|muhula|years?|miaka|mwaka|months?|miezi|mwezi)\b(?!\s*(?:ago|iliyopita|zilizopita))/g,
      /\b(muhula|miaka|mwaka|miezi|mwezi)\s+(\d+|moja|mmoja|mbili|tatu|nne)\b/g,
    ];
    durationPatterns.forEach((pattern, idx) => {
      for (const m of text.matchAll(pattern)) {
        if (overlaps(m.index, m.index + m[0].length)) continue;
        const amount = toNumber(idx === 0 ? m[1] : m[2]);
        const unit = idx === 0 ? m[2] : m[1];
        if (!Number.isFinite(amount)) continue;
        add('duration', toSemesters(amount, unit), m[0], m.index, m.index + m[0].length, 0.85, { amount, unit });
        reserve(m.index, m.index + m[0].length);
      }
    });
    // Semester
    const semesterPatterns = [
      { re: /\b(?:semester|sem|term)\s*(1|2|one|two|moja|mbili)\b/g, fn: (m) => toNumber(m[1]) },
      { re: /\b(first|second|1st|2nd)\s+(?:semester|sem|term)\b/g, fn: (m) => ({ first: 1, '1st': 1, second: 2, '2nd': 2 })[m[1]] },
      { re: /\bmuhula\s*(?:wa\s*)?(kwanza|pili|1|2)\b/g, fn: (m) => (m[1] === 'kwanza' || m[1] === '1' ? 1 : 2) },
      { re: /\b(?:this|current)\s+(?:semester|sem|term)\b|\b(?:muhula|semester|sem)\s+(?:huu|hii)\b/g, fn: () => 'current' },
      { re: /\b(?:next|upcoming)\s+(?:semester|sem|term)\b|\bmuhula\s+(?:ujao|ujayo)\b|\bsem\s+ijayo\b/g, fn: () => 'next' },
    ];
    for (const { re, fn } of semesterPatterns) for (const m of text.matchAll(re)) add('semester', fn(m), m[0], m.index, m.index + m[0].length, 0.9);
    // Year of study
    const yearWords = { first: 1, second: 2, third: 3, fourth: 4, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, kwanza: 1, pili: 2, tatu: 3, nne: 4 };
    const yearPatterns = [
      { re: /\byear\s*(1|2|3|4|one|two|three|four)\b/g, fn: (m) => toNumber(m[1]) },
      { re: /\b(first|second|third|fourth|1st|2nd|3rd|4th)\s*year\b/g, fn: (m) => yearWords[m[1]] },
      { re: /\bmwaka\s*wa\s*(kwanza|pili|tatu|nne)\b/g, fn: (m) => yearWords[m[1]] },
    ];
    for (const { re, fn } of yearPatterns) for (const m of text.matchAll(re)) add('yearOfStudy', fn(m), m[0], m.index, m.index + m[0].length, 0.85);
    // Credits, academic years, calendar dates
    for (const m of text.matchAll(/\b(\d+)\s*(?:credits?|cus?|credit units)\b/g)) add('credit', Number(m[1]), m[0], m.index, m.index + m[0].length, 0.85);
    for (const m of text.matchAll(/\b(20\d{2})\s*[/-]\s*(20\d{2})\b/g)) add('academicYear', `${m[1]}/${m[2]}`, m[0], m.index, m.index + m[0].length, 0.9);
    const monthRe = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b(?:\s+(\d{1,2}(?:st|nd|rd|th)?|\d{4}))?/g;
    for (const m of text.matchAll(monthRe)) {
      if (m[1] === 'may' && !m[2]) continue;
      add('date', m[0], m[0], m.index, m.index + m[0].length, 0.7);
    }
    return entities;
  }

  _markCodeTokens(tokens, entities) {
    entities.filter((e) => e.type === 'courseCode').forEach((entity) => {
      tokens.forEach((t) => {
        if (t.start >= entity.start && t.end <= entity.end) { t.pos = 'CODE'; t.concepts = []; t.recognised = true; }
      });
    });
  }

  _addExamTypeEntities(entities, tokens) {
    tokens.forEach((t) => t.concepts.forEach((concept) => {
      if (EXAM_TYPE_CONCEPTS[concept]) {
        entities.push({ type: 'examType', value: EXAM_TYPE_CONCEPTS[concept], text: t.text, start: t.start, end: t.end, confidence: t.corrected ? 0.75 : 0.9, negated: t.negated });
      }
    }));
  }

  // ------------------------------------------------ 8. negation detection

  /** NegEx-style: a cue negates the next few content tokens in its sentence, stopping at contrast words. */
  detectNegations(tokens) {
    const negations = [];
    const contrast = new Set(this.config.contrastWords || []);
    tokens.forEach((token, index) => {
      if (token.morphology?.negated) negations.push({ cue: token.text, cueIndex: index, type: 'morphological', scope: [token.text], scopeIndices: [index] });
      if (!this.negationCues.has(token.text)) return;
      const scopeIndices = [];
      let counted = 0;
      for (let j = index + 1; j < tokens.length && counted < NEGATION_WINDOW; j++) {
        const next = tokens[j];
        if (next.sentence !== token.sentence || contrast.has(next.text) || this.negationCues.has(next.text)) break;
        if (next.isStopWord) continue;
        next.negated = true;
        scopeIndices.push(j);
        counted++;
      }
      negations.push({ cue: token.text, cueIndex: index, type: 'lexical', scope: scopeIndices.map((j) => tokens[j].text), scopeIndices });
    });
    return negations;
  }

  // ------------------------- 9. chunking and dependency approximation

  chunk(tokens) {
    const chunks = [];
    const nominal = (t) => ['NOUN', 'NUM', 'CODE', 'UNK'].includes(t.pos);
    const verbal = (t) => ['VERB', 'MODAL', 'NEG'].includes(t.pos);
    const make = (type, from, to) => {
      const slice = tokens.slice(from, to);
      return { type, text: slice.map((t) => t.text).join(' '), tokenIndices: slice.map((t) => t.index), head: (slice.filter((t) => t.pos === 'VERB').pop() || slice[slice.length - 1]).text };
    };
    let i = 0;
    while (i < tokens.length) {
      const token = tokens[i];
      let j = i + 1;
      if (verbal(token)) {
        while (j < tokens.length && verbal(tokens[j]) && tokens[j].sentence === token.sentence) j++;
        chunks.push(make('VP', i, j));
      } else if (token.pos === 'PREP') {
        while (j < tokens.length && nominal(tokens[j]) && tokens[j].sentence === token.sentence) j++;
        if (j > i + 1) chunks.push(make('PP', i, j)); else j = i + 1;
      } else if (nominal(token)) {
        while (j < tokens.length && nominal(tokens[j]) && tokens[j].sentence === token.sentence) j++;
        chunks.push(make('NP', i, j));
      }
      i = j;
    }
    return chunks;
  }

  /** Heuristic dependency arcs (nsubj, neg, aux, dobj, prep_X) — an approximation, not a full parser. */
  buildDependencies(tokens) {
    const deps = [];
    const scan = (from, dir, window, predicate) => {
      for (let k = from + dir; k >= 0 && k < tokens.length && Math.abs(k - from) <= window; k += dir) {
        if (tokens[k].sentence === tokens[from].sentence && predicate(tokens[k])) return tokens[k];
      }
      return null;
    };
    const arc = (head, relation, dep) => deps.push({ head: head.text, headIndex: head.index, relation, dependent: dep.text, dependentIndex: dep.index ?? null });
    tokens.forEach((verb) => {
      if (verb.pos !== 'VERB') return;
      const subject = scan(verb.index, -1, 3, (t) => t.pos === 'PRON');
      if (subject) arc(verb, 'nsubj', subject);
      else if (verb.morphology) arc(verb, 'nsubj', { text: `(implicit subject: ${verb.morphology.prefix})`, index: null });
      const negation = scan(verb.index, -1, 3, (t) => t.pos === 'NEG');
      if (negation) arc(verb, 'neg', negation);
      else if (verb.morphology?.negated) arc(verb, 'neg', { text: `(morphological: ${verb.morphology.prefix})`, index: null });
      const aux = scan(verb.index, -1, 3, (t) => t.pos === 'MODAL');
      if (aux) arc(verb, 'aux', aux);
      const object = scan(verb.index, 1, 4, (t) => t.pos === 'NOUN' || t.pos === 'CODE');
      if (object) arc(verb, 'dobj', object);
      const prep = scan(verb.index, 1, 6, (t) => t.pos === 'PREP');
      if (prep) {
        const complement = scan(prep.index, 1, 3, (t) => ['NOUN', 'CODE', 'NUM'].includes(t.pos));
        if (complement) arc(verb, `prep_${prep.text}`, complement);
      }
    });
    return deps;
  }

  // ------------------------------- 5. keyword and phrase extraction

  extractKeywords(tokens, limit = 8) {
    const terms = new Map();
    tokens.forEach((t) => {
      if (t.isNumber || t.isStopWord || ['CODE', 'WH', 'NEG', 'PREP', 'PRON', 'STOP', 'MODAL'].includes(t.pos)) return;
      const hasConcept = t.concepts.length > 0;
      const term = hasConcept ? t.concepts[0] : t.stem;
      if (term.length < 3) return;
      const weight = (this.idf.get(`${hasConcept ? 'c' : 's'}:${term}`) ?? this.defaultIdf) * (hasConcept ? 1.2 : 1);
      const previous = terms.get(term);
      if (!previous || previous.weight < weight) terms.set(term, { term, weight, concept: hasConcept });
    });
    return [...terms.values()].map((k) => ({ ...k, weight: round2(k.weight) })).sort((a, b) => b.weight - a.weight).slice(0, limit);
  }

  extractKeyphrases(tokens, chunks) {
    const phrases = new Set(chunks.filter((c) => c.type === 'NP' && c.tokenIndices.length > 1).map((c) => c.text));
    let run = [];
    const flush = () => {
      for (let n = 2; n <= 3; n++) for (let s = 0; s + n <= run.length; s++) phrases.add(run.slice(s, s + n).map((t) => t.text).join(' '));
      run = [];
    };
    tokens.forEach((t) => { if (t.concepts.length && !t.isStopWord) run.push(t); else flush(); });
    flush();
    return [...phrases];
  }

  // --------------- 10. TF-IDF / n-gram features and intent classification

  featuresOf(text) {
    const normalized = this.normalize(text).replace(CODE_STRIP_RE, ' ');
    return this._featuresFromTokens(this._annotate(this.tokenize(normalized)));
  }

  _featuresFromTokens(tokens) {
    const unigrams = [];
    tokens.forEach((t) => {
      if (['NUM', 'CODE', 'PREP', 'PRON', 'NEG', 'STOP'].includes(t.pos)) return;
      if ((t.pos === 'WH' || t.pos === 'MODAL') && !t.concepts.length) return;
      if (t.concepts.length) unigrams.push(`c:${t.concepts[0]}`);
      else if (t.stem.length > 2) unigrams.push(`s:${t.stem}`);
    });
    const bigrams = [];
    for (let i = 0; i + 1 < unigrams.length; i++) bigrams.push(`b:${unigrams[i]}|${unigrams[i + 1]}`);
    return { unigrams, bigrams, all: [...unigrams, ...bigrams] };
  }

  /**
   * Intent score = 0.40·TF-IDF cosine + 0.20·keyword coverage + 0.30·best phrase match + entity boosts.
   * Everything is data-driven from intents.json.
   */
  classifyIntent(tokens, entities, normalizedText) {
    const empty = { name: 'unknown', label: 'Unknown', confidence: 0, score: 0, ranked: [], ambiguous: false, alternative: null, matchedPhrase: null, missingEntities: [] };
    if (!this.intentIndex.length || !tokens.length) return empty;
    const features = this._featuresFromTokens(tokens);
    const counts = new Map();
    features.all.forEach((f) => counts.set(f, (counts.get(f) || 0) + 1));
    const queryVector = this._weights(counts);
    const unigramSet = new Set(features.unigrams);
    const conceptSet = new Set(tokens.flatMap((t) => t.concepts));
    const examTypes = new Set(entities.filter((e) => e.type === 'examType').map((e) => e.value));
    const multipleExamTypes = examTypes.size >= 2;

    let ranked = this.intentIndex.map((entry) => {
      const cosine = cosineSimilarity(queryVector, entry.vector);
      const coverage = entry.keywords.length ? entry.keywords.filter((k) => conceptSet.has(k)).length / entry.keywords.length : 0;
      let phraseScore = 0;
      let matchedPhrase = null;
      for (const phrase of entry.phrases) {
        let s = 0;
        if (phrase.normalized && normalizedText.includes(phrase.normalized)) s = 1;
        else if (phrase.features.size) {
          const hits = [...phrase.features].filter((f) => unigramSet.has(f)).length;
          s = (hits / phrase.features.size) * Math.min(1, 0.5 + 0.25 * phrase.features.size);
        }
        if (s > phraseScore) { phraseScore = s; matchedPhrase = phrase.text; }
      }
      let boost = 0;
      for (const [key, value] of Object.entries(entry.entityBoosts)) {
        const [type, subtype] = key.split(':');
        if (type === 'examType' && multipleExamTypes) continue;
        if (entities.some((e) => e.type === type && (!subtype || e.value === subtype))) boost += value;
      }
      const score = 0.4 * cosine + 0.2 * coverage + 0.3 * phraseScore + boost;
      return { id: entry.id, label: entry.label, score: round2(score * 100) / 100, rawScore: score, cosine: round2(cosine), keywordCoverage: round2(coverage), phraseScore: round2(phraseScore), boost: round2(boost), matchedPhrase, requiredEntities: entry.requiredEntities };
    });

    ranked = ranked.map((entry) => {
      if (!entry.id.endsWith('_guidance')) return entry;
      const definition = this.intentIndex.find((candidate) => candidate.id === entry.id);
      const exactPhrase = (definition?.phrases || []).some((phrase) => phrase.normalized && normalizedText.includes(phrase.normalized));
      if (!exactPhrase) return entry;
      return { ...entry, rawScore: entry.rawScore + 0.25, score: round2((entry.rawScore + 0.25) * 100) / 100, matchedPhrase: 'exact procedural guidance phrase' };
    });

    const proceduralPatterns = [
      { id: 'credit_transfer_guidance', re: /\b(?:requirements?|which documents?|how (?:can|do)|application procedure|minimum grade|maximum transferable|credit transfer deadline)\b.*\b(?:credit|credits?|transfer)\b|\b(?:credit|credits?|transfer)\b.*\b(?:requirement|documents?|application procedure|deadline)\b/i },
      { id: 'supplementary_guidance', re: /\b(?:what is (?:a |the )?supplementary|what happens if .*supplementary|difference between .*special.*supplementary|how .*supplementary.*(?:apply|register|fee|deadline)|supplementary.*(?:fee|deadline))\b/i },
      { id: 'academic_leave_guidance', re: /\b(?:how .*apply.*academic leave|what happens .*return.*academic leave|return from academic leave|resume studies after leave|academic leave.*(?:documents?|duration|application)|ninaombaje .*likizo .*masomo)\b/i },
      { id: 'prerequisite_guidance', re: /\b(?:what (?:is|are) (?:a |the )?prerequisite|what happens if i fail .*prerequisite|register .*without .*prerequisite)\b/i },
    ];
    for (const route of proceduralPatterns) {
      if (!route.re.test(normalizedText)) continue;
      ranked = ranked.map((entry) => entry.id === route.id
        ? { ...entry, rawScore: 1.2, score: 1.2, matchedPhrase: 'procedural query pattern' }
        : entry);
      break;
    }
    ranked = ranked.sort((a, b) => b.rawScore - a.rawScore);

    const registrationEvidence = /\b(?:register(?:ed|ing)?|registration|enrol(?:led|ling)?|enroll(?:ed|ing)?|unit|course|prerequisite)\b/i.test(normalizedText);
    if (!registrationEvidence) {
      ranked = ranked.map((entry) => entry.id === 'unit_registration'
        ? { ...entry, rawScore: Math.min(entry.rawScore, INTENT_UNKNOWN_THRESHOLD - 0.01) }
        : entry);
      ranked.sort((a, b) => b.rawScore - a.rawScore);
    }

    const top = ranked[0];
    const second = ranked[1];
    const score = Math.min(1, top.rawScore);
    const strongEnough = score >= INTENT_UNKNOWN_THRESHOLD;
    const ambiguous = strongEnough && Boolean(second) && top.rawScore - second.rawScore < AMBIGUITY_MARGIN && second.rawScore >= INTENT_UNKNOWN_THRESHOLD;
    const name = strongEnough ? top.id : 'unknown';
    return {
      name,
      label: strongEnough ? top.label : 'Unknown',
      confidence: round2(strongEnough ? score * (ambiguous ? 0.85 : 1) : score * 0.5),
      score: round2(score),
      ranked: ranked.slice(0, 4).map(({ rawScore, requiredEntities, ...rest }) => rest),
      ambiguous,
      alternative: ambiguous ? second.id : null,
      matchedPhrase: strongEnough ? top.matchedPhrase : null,
      missingEntities: strongEnough ? top.requiredEntities.filter((type) => !entities.some((e) => e.type === type)) : [],
    };
  }

  /** TF-IDF retrieval over arbitrary documents [{id,text}] — used for regulation/parameter lookup. */
  rankDocuments(query, docs, topK = 3) {
    const docFeatures = docs.map((d) => ({ id: d.id, features: this.featuresOf(d.text).all }));
    const df = new Map();
    docFeatures.forEach((d) => new Set(d.features).forEach((f) => df.set(f, (df.get(f) || 0) + 1)));
    const idf = (f) => Math.log((docs.length + 1) / ((df.get(f) || 0) + 1)) + 1;
    const vectorOf = (features) => {
      const counts = new Map();
      features.forEach((f) => counts.set(f, (counts.get(f) || 0) + 1));
      const v = new Map();
      for (const [f, c] of counts) v.set(f, (1 + Math.log(c)) * idf(f));
      return v;
    };
    const q = vectorOf(this.featuresOf(query).all);
    return docFeatures.map((d) => ({ id: d.id, score: round2(cosineSimilarity(q, vectorOf(d.features))) })).sort((a, b) => b.score - a.score).slice(0, topK);
  }

  // ---------------------------------------------------- cue-based facts

  /** Maps lexical cues (intents.json → factCues) to candidate facts, honouring negation scope. */
  extractFacts(tokens) {
    const questionLike = tokens.some((t) => t.pos === 'MODAL' || t.pos === 'WH');
    const found = new Map();
    for (const cue of this.config.factCues || []) {
      const groups = (cue.concepts || []).map((c) => c.split('|'));
      if (!groups.length) continue;
      const matched = [];
      let complete = true;
      for (const group of groups) {
        const hits = tokens.filter((t) => t.pos !== 'CODE' && t.concepts.some((c) => group.includes(c)));
        if (!hits.length) { complete = false; break; }
        matched.push(...hits);
      }
      if (!complete) continue;
      const negated = matched.some((t) => t.negated);
      if (cue.polarity === 'negated' && !negated) continue;
      if (cue.polarity === 'affirmed' && (negated || questionLike)) continue;
      if (!cue.polarity && negated && !cue.flipOnNegation) continue; // do not assert a cue whose meaning is negated
      let value = cue.value;
      if (cue.flipOnNegation && negated && typeof value === 'boolean') value = !value;
      const cf = round2(cue.cf * (matched.some((t) => t.corrected) ? 0.9 : 1));
      const candidate = { fact: cue.fact, value, cf, cueId: cue.id, negated, evidence: [...new Set(matched.map((t) => t.text))] };
      const existing = found.get(cue.fact);
      if (!existing || candidate.cf > existing.cf) found.set(cue.fact, { ...candidate, conflictedWith: existing && existing.value !== value ? existing.cueId : null });
    }
    return [...found.values()];
  }

  // ------------------------------------------------------ full pipeline

  analyze(rawText) {
    const original = String(rawText ?? '');
    const normalized = this.normalize(original);
    const tokens = this._annotate(this.tokenize(normalized));
    const language = this.detectLanguage(tokens);
    const entities = this.extractEntities(normalized);
    this._markCodeTokens(tokens, entities);
    const negations = this.detectNegations(tokens);
    this._addExamTypeEntities(entities, tokens);
    entities.sort((a, b) => a.start - b.start);
    const chunks = this.chunk(tokens);
    const dependencies = this.buildDependencies(tokens);
    const keywords = this.extractKeywords(tokens);
    const keyphrases = this.extractKeyphrases(tokens, chunks);
    const intent = this.classifyIntent(tokens, entities, normalized);
    const facts = this.extractFacts(tokens);
    const corrections = tokens.filter((t) => t.corrected).map((t) => t.corrected);
    const unrecognised = tokens.filter((t) => t.pos === 'UNK').map((t) => t.text);

    const warnings = [];
    if (!tokens.length) warnings.push('The question is empty or contains no readable words.');
    if (tokens.length && intent.name === 'unknown') warnings.push('The intent of the question could not be determined.');
    if (intent.ambiguous) warnings.push(`The question is ambiguous between "${intent.name}" and "${intent.alternative}".`);
    if (corrections.length) warnings.push(`Possible spelling corrections applied: ${corrections.map((c) => `${c.from}→${c.to}`).join(', ')}.`);
    if (tokens.length && tokens.length <= 2 && !entities.length) warnings.push('The question is very short; details may be missing.');

    return {
      original,
      normalized,
      tokens: tokens.map((t) => ({ index: t.index, text: t.text, lang: t.lang, pos: t.pos, stem: t.stem, concepts: t.concepts, isStopWord: t.isStopWord, negated: t.negated, corrected: t.corrected ? t.corrected.to : null, morphology: t.morphology ? { root: t.morphology.root, prefix: t.morphology.prefix, tense: t.morphology.tense, negated: t.morphology.negated } : null, sentence: t.sentence })),
      language,
      entities,
      negations,
      chunks,
      dependencies,
      keywords,
      keyphrases,
      intent,
      facts,
      corrections,
      unrecognised,
      warnings,
    };
  }
}