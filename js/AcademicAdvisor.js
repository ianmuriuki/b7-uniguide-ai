/**
 * AcademicAdvisor.js — the ONLY module the frontend needs to import.
 *
 *   const advisor = await AcademicAdvisor.create({ basePath: './knowledge/' });
 *   const result  = advisor.answerStudentQuestion(question, studentProfile, providedFacts, options);
 *
 * Connects NLPEngine (language → intent/entities/facts) with InferenceEngine (rules → decisions)
 * and Explainability (WHY/HOW/policy citations). Never throws: errors become an "uncertain" result.
 */
import { NLPEngine, normaliseCourseCode } from './NLPEngine.js';
import { InferenceEngine } from './InferenceEngine.js';
import { Explainability } from './Explainability.js';

const MIN_DECISION_CF = 0.35;
const MAX_QUESTIONS = 3;
const SOURCE_PRIORITY = { profile: 1, nlp: 2, context: 3, user: 4 };
const COLORS = { eligible: '#2e7d32', ineligible: '#c62828', uncertain: '#f9a825', information: '#1565c0' };
const SECONDARY_ROUTE_INTENTS = new Set(['special_exam', 'retake', 'supplementary_exam']);
const GUIDANCE_CATEGORIES = {
  credit_transfer_guidance: 'credit_transfer',
  supplementary_guidance: 'supplementary',
  academic_leave_guidance: 'academic_leave',
  prerequisite_guidance: 'registration',
};
// Bridge between NLP entity types and knowledge-base fact names.
const ENTITY_TO_FACTS = {
  mark: ['exam_mark_pct', 'transfer_grade_pct'],
  attempt: ['attempt_number'],
  daysAgo: ['days_since_exam'],
  duration: ['leave_duration_semesters'],
  gpa: ['gpa'],
  creditShare: ['transfer_credit_pct'],
  yearsAgo: ['course_age_years'],
};
const DEFAULT_POSITIVE_OUTCOMES = { exam_route: ['special', 'supplementary', 'retake'], progression_status: ['proceed', 'proceed_with_carryover'] };

export class AcademicAdvisor {
  constructor({ kb = {}, courses = { courses: [] }, regulations = {}, intents = {}, loadWarnings = [], knowledgeFileStatus = null } = {}) {
    this.kb = kb || {};
    this.regulations = regulations || {};
    this.courseList = Array.isArray(courses?.courses) ? courses.courses : [];
    this.courseMap = new Map(this.courseList.map((c) => [normaliseCourseCode(c.code), c]));
    this.nlp = new NLPEngine(intents, courses);
    this.engine = new InferenceEngine(this.kb, this.regulations);
    this.explain = new Explainability({ kb: this.kb, regulations: this.regulations });
    this.positiveOutcomes = { ...DEFAULT_POSITIVE_OUTCOMES, ...(this.kb.outcomeClasses || {}) };
    this.loadWarnings = [...loadWarnings, ...this.nlp.loadWarnings, ...this.engine.warnings];
    this.knowledgeFileStatus = knowledgeFileStatus ? { ...knowledgeFileStatus } : null;
    this.disclaimer = this.explain.getDisclaimer();
  }

  /** Load the four JSON files with fetch(); missing/invalid files degrade gracefully. */
  static async create({ basePath = './knowledge/', fetchImpl } = {}) {
    const base = basePath.endsWith('/') ? basePath : `${basePath}/`;
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const loadWarnings = [];
    const knowledgeFileStatus = {};
    const load = async (file, fallback) => {
      try {
        if (!doFetch) throw new Error('fetch is not available');
        const response = await doFetch(base + file);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        knowledgeFileStatus[file] = 'loaded';
        return data;
      } catch (error) {
        knowledgeFileStatus[file] = 'failed';
        loadWarnings.push(`Could not load ${file}: ${error.message}`);
        return fallback;
      }
    };
    const [kb, courses, regulations, intents] = await Promise.all([
      load('kb.json', { meta: {}, rules: [], goals: {}, factDefinitions: {} }),
      load('courses.json', { courses: [] }),
      load('regulations.json', { parameters: {}, clauses: [] }),
      load('intents.json', { intents: [] }),
    ]);
    return new AcademicAdvisor({ kb, courses, regulations, intents, loadWarnings, knowledgeFileStatus });
  }

  static fromData(data) { return new AcademicAdvisor(data); }

  // ------------------------------------------------------------ public helpers

  getStudentProfileTemplate() {
    return { studentId: '', name: '', yearOfStudy: 1, currentSemester: 1, gpa: undefined, completedCourses: [], currentSemesterCredits: 0, feeCleared: true, registrationOpen: true, prerequisiteWaiver: false, semestersCompleted: 0, outstandingFailedUnits: 0, consecutiveProbationSemesters: 0, retakeCount: 0, attemptNumber: 1, extraFacts: {} };
  }
  getCourses() { return [...this.courseList]; }
  getCourse(code) { return this.courseMap.get(normaliseCourseCode(code)) || null; }
  getSupportedIntents() { return this.nlp.getSupportedIntents(); }
  getLoadWarnings() { return [...this.loadWarnings]; }
  getKnowledgeStatus() {
    const requiredFiles = ['kb.json', 'courses.json', 'regulations.json', 'intents.json'];
    const files = this.knowledgeFileStatus
      ? { ...this.knowledgeFileStatus }
      : Object.fromEntries(requiredFiles.map((file) => [file, 'provided in memory']));
    const failedFiles = this.knowledgeFileStatus
      ? requiredFiles.filter((file) => files[file] !== 'loaded')
      : [];
    const dataUsable = this.engine.rules.length > 0
      && Object.keys(this.kb.goals || {}).length > 0
      && this.courseList.length > 0
      && Array.isArray(this.nlp.config.intents)
      && this.nlp.config.intents.length > 0
      && Object.keys(this.regulations.parameters || {}).length > 0
      && Array.isArray(this.regulations.clauses)
      && this.regulations.clauses.length > 0;
    const ok = failedFiles.length === 0 && dataUsable;

    return {
      ok,
      rules: this.engine.rules.length,
      courses: this.courseList.length,
      officialPolicy: Boolean(this.kb.meta?.officialPolicy),
      status: this.kb.meta?.status || 'unknown',
      notice: this.disclaimer,
      files,
      failedFiles,
      warnings: this.getLoadWarnings(),
    };
  }

  /** Nested prerequisite tree; statuses: target | completed | missing | unknown. */
  getPrerequisiteTree(code, completedCourses = null) {
    const completed = Array.isArray(completedCourses) ? new Set(completedCourses.map(normaliseCourseCode)) : null;
    const build = (courseCode, path, parentDone, isRoot) => {
      const key = normaliseCourseCode(courseCode);
      const course = this.courseMap.get(key);
      let status = 'target';
      if (!isRoot) status = !completed ? 'unknown' : completed.has(key) ? 'completed' : parentDone ? 'completed' : 'missing';
      const node = { code: key, name: course?.name ?? 'Unknown course', credits: course?.credits ?? null, status, inCatalogue: Boolean(course), assumed: Boolean(completed) && status === 'completed' && !completed.has(key), children: [] };
      if (course && !path.includes(key)) {
        for (const prerequisite of course.prerequisites || []) node.children.push(build(prerequisite, [...path, key], !isRoot && status === 'completed', false));
      }
      return node;
    };
    return build(code, [], false, true);
  }

  // ------------------------------------------------------------- main API

  answerStudentQuestion(question, studentProfile = {}, providedFacts = {}, options = {}) {
    try {
      return this._answer(String(question ?? ''), this._sanitiseProfile(studentProfile), providedFacts || {}, options || {});
    } catch (error) {
      const result = this._emptyResult(String(question ?? ''));
      result.answer = 'Sorry, something went wrong while processing the question. No decision was made.';
      result.explanation = `${result.answer} (${error.message})`;
      result.suggestions = ['Rephrase the question or try again.'];
      result.warnings.push(`Internal error: ${error.message}`);
      return this._finalise(result);
    }
  }

  // ------------------------------------------------------------ internals

  _sanitiseProfile(profile) {
    const p = profile && typeof profile === 'object' ? { ...profile } : {};
    if (Array.isArray(p.completedCourses)) p.completedCourses = p.completedCourses.map(normaliseCourseCode);
    return p;
  }

  _emptyResult(question) {
    return { question, answer: '', intent: 'unknown', intentLabel: '', eligible: null, decisionStatus: 'uncertain', confidence: 0, certaintyFactor: 0, extractedFacts: {}, matchedRules: [], ruleChain: [], explanation: '', whyExplanation: '', howExplanation: '', policyReferences: [], prerequisites: [], suggestions: [], visualizationData: {}, outcome: null, conflicts: [], missingInformation: [], unknownPolicies: [], entities: [], nlp: null, warnings: [...this.loadWarnings], disclaimer: this.disclaimer };
  }

  _finalise(result) {
    result.confidence = Math.round(Math.max(0, Math.min(1, result.confidence)) * 100) / 100;
    result.certaintyFactor = Math.round(Math.max(-1, Math.min(1, result.certaintyFactor)) * 100) / 100;
    result.visualizationData = { color: COLORS[result.decisionStatus] || COLORS.uncertain, decisionStatus: result.decisionStatus, ...result.visualizationData };
    return result;
  }

  _answer(question, profile, providedFacts, options) {
    const nlp = this.nlp.analyze(question);
    const intentId = options.intentOverride || nlp.intent.name;
    const result = this._emptyResult(question);
    result.nlp = nlp;
    result.entities = nlp.entities;
    result.intent = intentId;
    result.intentLabel = options.intentOverride ? intentId : nlp.intent.label;
    result.visualizationData = this._nlpVisualization(nlp);
    nlp.warnings.forEach((w) => result.warnings.push(w));

    if (!nlp.tokens.length) return this._needInfo(result, 'Please type a question about registration, examinations, retakes, academic leave, credit transfer or progression.', nlp);
    if (intentId === 'greeting') return this._greeting(result);
    if (intentId === 'unknown' || !intentId) return this._needInfo(result, 'I could not understand what you want to know. I can help with registration prerequisites, supplementary/special exams, retakes, academic leave, credit transfer, GPA and progression.', nlp);
    if (intentId === 'prerequisite_info') return this._prerequisiteInfo(result, nlp, profile);
    if (GUIDANCE_CATEGORIES[intentId]) return this._topicGuidance(result, question, GUIDANCE_CATEGORIES[intentId]);
    if (intentId === 'timeline_semester') return this._clauseInfo(result, 'timeline', 'Semester and timeline information (illustrative):');
    if (intentId === 'regulation_lookup') return this._regulationLookup(result, question);
    if (intentId === 'gpa_threshold') return this._thresholdInfo(result, question, nlp, profile);
    if (this.kb.goals?.[intentId]) return this._decisionFlow(result, nlp, intentId, profile, providedFacts, options);
    return this._needInfo(result, `The intent "${intentId}" is not supported by the loaded knowledge base.`, nlp);
  }

  _nlpVisualization(nlp) {
    return { tokens: nlp.tokens.map((t) => ({ text: t.text, pos: t.pos, lang: t.lang, concepts: t.concepts, negated: t.negated, stopWord: t.isStopWord })), entities: nlp.entities.map((e) => ({ type: e.type, value: e.value, text: e.text, confidence: e.confidence })), negations: nlp.negations, chunks: nlp.chunks, dependencies: nlp.dependencies, keywords: nlp.keywords, language: nlp.language, intentRanking: nlp.intent.ranked };
  }

  _needInfo(result, message, nlp) {
    const examples = this.getSupportedIntents().filter((i) => i.examples?.en?.length).slice(0, 5).map((i) => i.examples.en[0]);
    result.answer = message;
    result.explanation = `${message} ${this.disclaimer}`;
    result.whyExplanation = 'WHY: the system only answers when it can identify the intent and has evidence; otherwise it says so instead of guessing.';
    result.howExplanation = `HOW: NLP intent ranking was ${JSON.stringify(nlp.intent.ranked.slice(0, 2).map((r) => `${r.id}:${r.score}`))}; no rule chain was started.`;
    result.suggestions = examples.length ? [`Try a question like: "${examples.join('" or "')}"`] : ['Try rephrasing your question.'];
    result.confidence = Math.min(0.3, nlp.intent.confidence || 0);
    return this._finalise(result);
  }

  _greeting(result) {
    result.decisionStatus = 'information';
    result.answer = 'Hello! I am UniGuide AI. Ask me about unit registration prerequisites, supplementary or special exams, retakes, academic leave, credit transfer, GPA thresholds or progression.';
    result.explanation = `${result.answer} ${this.disclaimer}`;
    result.suggestions = this.getSupportedIntents().filter((i) => i.examples?.en?.length && i.id !== 'greeting').slice(0, 4).map((i) => i.examples.en[0]);
    result.confidence = 0.9;
    result.certaintyFactor = 1;
    return this._finalise(result);
  }

  _pickCourse(nlp) {
    const entities = nlp.entities.filter((e) => e.type === 'courseCode').sort((a, b) => b.confidence - a.confidence);
    if (!entities.length) return null;
    const entity = entities[0];
    return { entity, code: entity.value, course: this.courseMap.get(entity.value) || null, others: [...new Set(entities.slice(1).map((e) => e.value))].filter((c) => c !== entity.value) };
  }

  _prerequisiteInfo(result, nlp, profile) {
    const picked = this._pickCourse(nlp);
    result.decisionStatus = 'information';
    if (!picked) {
      result.decisionStatus = 'uncertain';
      result.answer = 'Which unit do you mean? Please include a course code such as COM 316.';
      result.suggestions = ['Example: "What are the prerequisites for COM 316?"'];
      result.explanation = result.answer;
      return this._finalise(result);
    }
    if (!picked.course) {
      result.decisionStatus = 'uncertain';
      result.answer = `I could not find ${picked.code} in the course catalogue that was loaded (sample data), so I cannot list its prerequisites.`;
      result.explanation = `${result.answer} ${this.disclaimer}`;
      result.suggestions = ['Check the course code, or ask the department for the official unit outline.'];
      result.policyReferences = this.explain.getPolicyReferences([], ['ILL-REG-1']);
      return this._finalise(result);
    }
    const tree = this.getPrerequisiteTree(picked.code, profile.completedCourses);
    const direct = tree.children;
    result.prerequisites = direct.map((n) => ({ code: n.code, name: n.name, credits: n.credits, completed: n.status === 'completed' ? true : n.status === 'missing' ? false : null, status: n.status }));
    const list = direct.length ? direct.map((n) => `${n.code} (${n.name})`).join(', ') : 'none';
    const missing = direct.filter((n) => n.status === 'missing').map((n) => n.code);
    result.answer = `${picked.code} — ${picked.course.name}: direct prerequisites: ${list}.` + (Array.isArray(profile.completedCourses) ? (missing.length ? ` You still need: ${missing.join(', ')}.` : ' You have completed all direct prerequisites.') : '');
    Object.assign(result.visualizationData, this._courseVisualization(tree));
    result.policyReferences = this.explain.getPolicyReferences([], ['ILL-REG-1']);
    result.explanation = `${result.answer} ${this.explain.citation('ILL-REG-1')} ${this.disclaimer}`;
    result.whyExplanation = `WHY: the catalogue lists these units as prerequisites of ${picked.code}; clause ILL-REG-1 says a student registers only after completing them.`;
    result.howExplanation = `HOW: the course code was extracted by NER (confidence ${picked.entity.confidence}) and looked up in courses.json; the prerequisite tree was expanded recursively.`;
    result.suggestions = ['Ask "Can I register for ' + picked.code + '?" to check your personal eligibility.'];
    result.certaintyFactor = 1;
    result.confidence = Math.round(0.6 + 0.4 * nlpConfidence(nlp) * (picked.entity.confidence)) / 1;
    result.confidence = 0.5 + 0.5 * Math.min(1, nlp.intent.confidence) * picked.entity.confidence;
    return this._finalise(result);
  }

  _courseVisualization(tree) {
    const nodeStatuses = {};
    const edges = [];
    const walk = (node) => {
      nodeStatuses[node.code] = node.status;
      node.children.forEach((child) => { edges.push({ from: child.code, to: node.code }); walk(child); });
    };
    walk(tree);
    return { targetCourse: tree.code, prerequisiteTree: tree, highlightNodes: Object.keys(nodeStatuses), highlightEdges: edges, nodeStatuses };
  }

  _clauseInfo(result, category, heading) {
    const clauses = (this.regulations.clauses || []).filter((c) => c.category === category);
    result.decisionStatus = clauses.length ? 'information' : 'uncertain';
    if (!clauses.length) {
      result.answer = 'No clauses for this topic are loaded in regulations.json, so I cannot answer. Please check the official academic calendar.';
      result.explanation = result.answer;
      return this._finalise(result);
    }
    result.answer = `${heading} ${clauses.map((c) => c.text).join(' ')}`;
    result.policyReferences = this.explain.getPolicyReferences([], clauses.map((c) => c.id));
    result.explanation = `${result.answer} ${this.disclaimer}`;
    result.whyExplanation = 'WHY: this is a general information question; the matching regulation clauses are quoted from regulations.json.';
    result.howExplanation = `HOW: the intent was classified as "${result.intent}" and the clauses of category "${category}" were retrieved.`;
    result.suggestions = ['Exact dates come from the official academic calendar published by the university.'];
    result.confidence = 0.6;
    result.certaintyFactor = 0.6;
    return this._finalise(result);
  }

  _regulationLookup(result, question) {
    const docs = (this.regulations.clauses || []).map((c) => ({ id: c.id, text: `${c.title}. ${c.text}` }));
    const ranked = this.nlp.rankDocuments(question, docs, 3).filter((r) => r.score >= 0.1);
    if (!ranked.length) {
      result.answer = 'I could not find a regulation clause that matches your question in the loaded (illustrative) regulations.';
      result.explanation = `${result.answer} ${this.disclaimer}`;
      result.suggestions = ['Rephrase using words such as supplementary, retake, leave, transfer or GPA.'];
      return this._finalise(result);
    }
    const lines = ranked.map((r) => { const c = this.regulations.clauses.find((x) => x.id === r.id); return `${c.id} ${c.title}: ${c.text}`; });
    result.decisionStatus = 'information';
    result.answer = `Most relevant clauses: ${lines.join(' | ')}`;
    result.policyReferences = this.explain.getPolicyReferences([], ranked.map((r) => r.id));
    result.explanation = `${result.answer} ${this.disclaimer}`;
    result.whyExplanation = `WHY: the question was matched to clauses using TF-IDF cosine similarity (best score ${ranked[0].score}).`;
    result.howExplanation = 'HOW: clause titles and texts were vectorised with concept/stem unigrams and bigrams; the highest cosine similarities were returned.';
    result.confidence = Math.min(0.9, 0.4 + ranked[0].score);
    result.certaintyFactor = ranked[0].score;
    result.visualizationData.retrieval = ranked;
    return this._finalise(result);
  }

  _topicGuidance(result, question, category) {
    const clauses = (this.regulations.clauses || []).filter(
      (clause) => clause.category === category && clause.id.startsWith('GUIDE-'),
    );
    let ranked = this.nlp.rankDocuments(
      question,
      clauses.map((clause) => ({ id: clause.id, text: `${clause.title}. ${clause.text}` })),
      4,
    ).filter((item) => item.score >= 0.05);

    if (!ranked.length && clauses.length) ranked = clauses.slice(0, 4).map((clause) => ({ id: clause.id, score: 0 }));
    if (!ranked.length) {
      result.answer = `I could not find topic guidance for "${category}" in the loaded knowledge base. Please confirm the current procedure with the Academic Registry.`;
      result.explanation = `${result.answer} ${this.disclaimer}`;
      result.suggestions = ['Check the current university handbook or ask the Academic Registry.'];
      return this._finalise(result);
    }

    const selected = ranked.map((item) => clauses.find((clause) => clause.id === item.id));
    result.decisionStatus = 'information';
    result.answer = `Relevant guidance — policy details require confirmation (TO BE CONFIRMED): ${selected.map((clause) => `${clause.id} ${clause.title}: ${clause.text}`).join(' | ')}`;
    result.policyReferences = this.explain.getPolicyReferences([], selected.map((clause) => clause.id));
    result.explanation = `${result.answer} ${this.disclaimer}`;
    result.whyExplanation = 'WHY: this is procedural guidance, not an eligibility decision. Retrieved material is marked as unverified unless its text states a narrowly verified fact.';
    result.howExplanation = `HOW: the question was classified as "${result.intent}" and matched against unverified guidance in regulations.json using the existing document-ranking method.`;
    result.suggestions = ['Confirm requirements, dates, fees and approval with the Academic Registry or the responsible department before acting.'];
    result.confidence = Math.min(0.85, 0.4 + ranked[0].score);
    result.certaintyFactor = ranked[0].score;
    result.visualizationData.retrieval = ranked;
    return this._finalise(result);
  }

  _thresholdInfo(result, question, nlp, profile) {
    const docs = Object.entries(this.regulations.parameters || {}).map(([name, p]) => ({ id: name, text: `${name.replace(/_/g, ' ')} ${p.description || ''}` }));
    const ranked = this.nlp.rankDocuments(question, docs, 3).filter((r) => r.score > 0);
    if (!ranked.length) {
      result.answer = 'I could not find a matching threshold in the loaded policy parameters.';
      result.explanation = `${result.answer} ${this.disclaimer}`;
      return this._finalise(result);
    }
    const params = this.regulations.parameters;
    const lines = ranked.map((r) => `${r.id.replace(/_/g, ' ')} = ${params[r.id].value} ${params[r.id].unit} (illustrative; ${params[r.id].clause})`);
    result.decisionStatus = 'information';
    result.answer = `Relevant thresholds: ${lines.join('; ')}.`;
    result.policyReferences = this.explain.getPolicyReferences([], ranked.map((r) => params[r.id].clause));
    result.certaintyFactor = 0.7;
    result.confidence = 0.5 + 0.4 * Math.min(1, nlp.intent.confidence);
    const gpa = nlp.entities.find((e) => e.type === 'gpa')?.value ?? profile.gpa;
    if (gpa !== undefined && this.kb.goals?.gpa_threshold) {
      const inf = this.engine.infer(this.kb.goals.gpa_threshold.fact, { gpa: { value: gpa, cf: 1, source: 'profile' } });
      if (inf.status === 'decided') {
        result.answer += ` With a GPA of ${gpa} you are ${inf.value ? 'in good standing' : 'not in good standing'} under the sample rules.`;
        result.matchedRules = inf.matchedRules;
        result.ruleChain = inf.ruleChain;
        result.whyExplanation = this.explain.explainWhy(inf, { goal: this.kb.goals.gpa_threshold });
        result.howExplanation = this.explain.explainHow(inf, { goal: this.kb.goals.gpa_threshold });
        result.policyReferences = this.explain.getPolicyReferences(inf.matchedRules, ranked.map((r) => params[r.id].clause));
      }
    }
    result.explanation = `${result.answer} ${this.disclaimer}`;
    result.suggestions = ['Confirm every threshold against the official handbook.'];
    return this._finalise(result);
  }

  // ------------------------------------------------------ decision flow

  _setFact(facts, name, fact) {
    const existing = facts.get(name);
    if (!existing || SOURCE_PRIORITY[fact.source] >= SOURCE_PRIORITY[existing.source]) facts.set(name, fact);
  }

  _buildFacts(nlp, profile, providedFacts, picked) {
    const facts = new Map();
    const notes = [];
    for (const [name, def] of Object.entries(this.kb.factDefinitions || {})) {
      if (def.profileKey && profile[def.profileKey] !== undefined && profile[def.profileKey] !== null) this._setFact(facts, name, { value: profile[def.profileKey], cf: 1, source: 'profile', evidence: `student profile (${def.profileKey})` });
    }
    Object.entries(profile.extraFacts || {}).forEach(([name, value]) => this._setFact(facts, name, { value, cf: 1, source: 'profile', evidence: 'student profile (extraFacts)' }));

    for (const [type, factNames] of Object.entries(ENTITY_TO_FACTS)) {
      const entity = nlp.entities.filter((e) => e.type === type).sort((a, b) => b.confidence - a.confidence)[0];
      if (entity) factNames.forEach((name) => this._setFact(facts, name, { value: entity.value, cf: entity.confidence, source: 'nlp', evidence: `"${entity.text}" in your question` }));
    }
    nlp.facts.forEach((f) => this._setFact(facts, f.fact, { value: f.value, cf: f.cf, source: 'nlp', evidence: `words: ${f.evidence.join(', ')}` }));

    if (picked?.course) {
      const course = picked.course;
      if (Array.isArray(profile.completedCourses)) {
        const done = new Set(profile.completedCourses);
        const missing = (course.prerequisites || []).filter((p) => !done.has(normaliseCourseCode(p)));
        this._setFact(facts, 'prerequisites_met', { value: missing.length === 0, cf: 1, source: 'context', evidence: missing.length ? `missing: ${missing.join(', ')}` : 'all catalogue prerequisites completed' });
      }
      const semesterEntity = nlp.entities.find((e) => e.type === 'semester');
      let semester = profile.currentSemester;
      if (semesterEntity && typeof semesterEntity.value === 'number') semester = semesterEntity.value;
      else if (semesterEntity?.value === 'next' && (semester === 1 || semester === 2)) semester = semester === 1 ? 2 : 1;
      if (semester === 1 || semester === 2) this._setFact(facts, 'unit_offered', { value: (course.offeredSemesters || []).includes(semester), cf: 1, source: 'context', evidence: `${course.code} is offered in semester(s) ${(course.offeredSemesters || []).join(', ')}; semester considered: ${semester}` });
      if (typeof profile.currentSemesterCredits === 'number') this._setFact(facts, 'semester_credit_total', { value: profile.currentSemesterCredits + (course.credits || 0), cf: 1, source: 'context', evidence: `${profile.currentSemesterCredits} registered + ${course.credits} for ${course.code}` });
    }
    Object.entries(providedFacts).forEach(([name, raw]) => {
      const value = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
      if (value !== undefined && value !== null) this._setFact(facts, name, { value, cf: 1, source: 'user', evidence: 'answered by the student' });
    });
    return { facts, notes };
  }

  _decisionFlow(result, nlp, intentId, profile, providedFacts, options) {
    const goal = this.kb.goals[intentId];
    if (!this.engine.rules.length) return this._needInfo(result, 'The knowledge base could not be loaded, so I cannot reason about academic regulations.', nlp);

    const definition = (this.nlp.config.intents || []).find((i) => i.id === intentId);
    const missingEntities = (definition?.requiredEntities || []).filter((type) => !nlp.entities.some((e) => e.type === type));
    if (missingEntities.includes('courseCode')) {
      result.answer = 'Which unit do you mean? Please include the course code (for example COM 316).';
      result.explanation = `${result.answer} ${this.disclaimer}`;
      result.suggestions = ['Example: "Can I register for COM 316 this semester?"'];
      result.missingInformation = [{ fact: 'courseCode', question: 'Which unit (course code) do you mean?' }];
      result.confidence = 0.2;
      return this._finalise(result);
    }

    const picked = this._pickCourse(nlp);
    const { facts } = this._buildFacts(nlp, profile, providedFacts, picked);
    const inference = this.engine.infer(goal.fact, Object.fromEntries(facts));

    // Show conflict resolution between exam routes for the exam-related intents.
    let route = null;
    if (SECONDARY_ROUTE_INTENTS.has(intentId) && this.kb.goals.exam_route_advice) {
      const r = this.engine.infer(this.kb.goals.exam_route_advice.fact, Object.fromEntries(facts));
      if (r.status === 'decided') route = r;
    }
    return this._compose(result, { nlp, intentId, goal, inference, route, facts, picked, profile });
  }

  _compose(result, { nlp, intentId, goal, inference, route, facts, picked, profile }) {
    const kind = goal.kind || (typeof inference.value === 'boolean' ? 'boolean' : 'categorical');
    const cfMagnitude = Math.abs(inference.certainty);
    let decisionStatus = 'uncertain';
    let eligible = null;
    let weak = false;

    if (inference.status === 'decided') {
      if (cfMagnitude < MIN_DECISION_CF) weak = true;
      else if (kind === 'boolean') { eligible = inference.value === true; decisionStatus = eligible ? 'eligible' : 'ineligible'; }
      else {
        const positive = (this.positiveOutcomes[goal.fact] || []).includes(inference.value);
        eligible = positive;
        decisionStatus = positive ? 'eligible' : 'ineligible';
      }
    }
    const headline = this.explain.summarizeDecision(goal, weak ? { ...inference, status: 'weak' } : inference, decisionStatus);
    const finalHeadline = weak ? this.explain.uncertaintyMessage(inference, goal, { weak: true }) : headline;
    if (weak) { eligible = null; decisionStatus = 'uncertain'; }

    // facts for the frontend
    const used = new Set(inference.usedInputs);
    result.extractedFacts = {};
    facts.forEach((f, name) => { result.extractedFacts[name] = { label: this.explain.factLabel(name), value: f.value, certainty: f.cf, source: f.source, evidence: f.evidence, usedInReasoning: used.has(name) }; });

    result.eligible = eligible;
    result.decisionStatus = decisionStatus;
    result.certaintyFactor = typeof inference.value === 'boolean' && inference.value === false ? -cfMagnitude : cfMagnitude;
    const intentFactor = 0.5 + 0.5 * Math.min(1, nlp.intent.confidence);
    result.confidence = inference.value === undefined ? 0.1 : cfMagnitude * intentFactor;
    if (decisionStatus === 'uncertain') result.confidence = Math.min(result.confidence, 0.4);
    result.outcome = inference.value === undefined ? null : { fact: goal.fact, value: inference.value, label: this.explain.formatValue(goal.fact, inference.value), provisional: inference.status === 'provisional' };
    result.matchedRules = inference.matchedRules;
    result.ruleChain = inference.ruleChain;
    result.conflicts = inference.conflicts;
    result.unknownPolicies = inference.unknownPolicies;
    result.missingInformation = inference.missingFacts;
    result.policyReferences = this.explain.getPolicyReferences(inference.matchedRules, [...inference.conflicts.map((c) => c.policyRef).filter(Boolean)]);

    const certaintyNote = `Confidence ${result.confidence.toFixed(2)}; certainty factor ${result.certaintyFactor.toFixed(2)}.`;
    result.answer = finalHeadline + (route && route.value !== undefined && intentId !== 'exam_route_advice' ? ` Overall recommended examination route: ${this.explain.formatValue('exam_route', route.value)} (certainty ${route.certainty.toFixed(2)}).` : '');
    result.explanation = this.explain.composeExplanation({ headline: result.answer, inference, goal, certaintyNote });
    result.whyExplanation = this.explain.explainWhy(inference, { goal, extractedFacts: result.extractedFacts });
    result.howExplanation = this.explain.explainHow(inference, { goal });

    // suggestions
    const suggestions = [];
    inference.missingFacts.slice(0, MAX_QUESTIONS).forEach((m) => suggestions.push(`Please tell me: ${m.question}`));
    inference.unknownPolicies.forEach((p) => suggestions.push(`Policy parameter "${p}" is not defined in the knowledge base; check the official handbook.`));
    if (inference.status === 'uncertain') suggestions.push('Refer this case to the Registrar: the available rules conflict.');
    if (nlp.intent.ambiguous) suggestions.push(`I read your question as "${nlp.intent.name}"; it could also be "${nlp.intent.alternative}". Rephrase if that is not what you meant.`);
    nlp.corrections.forEach((c) => suggestions.push(`I read "${c.from}" as "${c.to}".`));
    if (picked?.others.length) suggestions.push(`You mentioned more than one unit; I used ${picked.code}.`);
    if (picked && !picked.course) suggestions.push(`${picked.code} is not in the sample course catalogue, so catalogue-based checks were skipped.`);
    suggestions.push('Confirm the final decision with the Academic Registry — these rules are illustrative.');
    result.suggestions = suggestions;

    // prerequisites and visualisation
    if (picked?.course) {
      const tree = this.getPrerequisiteTree(picked.code, profile.completedCourses);
      result.prerequisites = tree.children.map((n) => ({ code: n.code, name: n.name, credits: n.credits, completed: n.status === 'completed' ? true : n.status === 'missing' ? false : null, status: n.status }));
      Object.assign(result.visualizationData, this._courseVisualization(tree));
    }
    Object.assign(result.visualizationData, {
      goalFact: goal.fact,
      goalTitle: goal.title,
      outcome: result.outcome,
      ruleChainIds: inference.ruleChain.map((r) => r.id),
      firedRuleIds: inference.matchedRules.map((r) => r.id),
      conflicts: inference.conflicts,
      routeComparison: route ? { value: route.value, certainty: route.certainty, conflicts: route.conflicts } : null,
      certainty: { certaintyFactor: result.certaintyFactor, confidence: result.confidence, intentConfidence: nlp.intent.confidence },
      trace: inference.trace,
    });
    return this._finalise(result);
  }
}

function nlpConfidence(nlp) { return Math.min(1, nlp.intent.confidence); }