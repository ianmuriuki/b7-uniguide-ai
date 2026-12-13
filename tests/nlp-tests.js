import { createSuite, assert, loadKnowledge } from './test-harness.js';
import { NLPEngine, stemEnglish, levenshtein, cosineSimilarity } from '../js/NLPEngine.js';

export async function runNLPTests() {
  const { intents, courses } = await loadKnowledge();
  const nlp = new NLPEngine(intents, courses);
  const suite = createSuite('NLP tests');
  const entity = (analysis, type) => analysis.entities.filter((e) => e.type === type);
  const fact = (analysis, name) => analysis.facts.find((f) => f.fact === name);

  suite.test('normalisation expands abbreviations and contractions', () => {
    assert.equal(nlp.normalize('PLZ  can\'t pay FEES!!'), 'please cannot pay fees!!');
  });
  suite.test('normalisation merges pre-requisite spellings', () => {
    assert.equal(nlp.normalize('Pre-requisites for COM316'), 'prerequisites for com316');
  });
  suite.test('tokenisation keeps decimals as one token', () => {
    assert.deepEqual(nlp.tokenize(nlp.normalize('My GPA is 2.6.')).map((t) => t.text), ['my', 'gpa', 'is', '2.6']);
  });
  suite.test('stop-word filtering flags function words but keeps question words', () => {
    const a = nlp.analyze('What is the pass mark?');
    assert.ok(a.tokens.find((t) => t.text === 'the').isStopWord, '"the" should be a stop word');
    assert.ok(!a.tokens.find((t) => t.text === 'what').isStopWord, '"what" should be kept');
  });
  suite.test('English stemming', () => {
    assert.equal(stemEnglish('registering'), 'register');
    assert.equal(stemEnglish('failed'), 'fail');
    assert.equal(stemEnglish('courses'), 'course');
  });
  suite.test('Kiswahili morphology: nimefeli = ni+me+feli (fail)', () => {
    const m = nlp.stemSwahili('nimefeli');
    assert.equal(m.root, 'feli'); assert.equal(m.concept, 'fail'); assert.equal(m.negated, false);
  });
  suite.test('Kiswahili negative verb: sijalipa is negated "pay"', () => {
    const m = nlp.stemSwahili('sijalipa');
    assert.equal(m.concept, 'pay'); assert.equal(m.negated, true);
  });
  suite.test('Levenshtein distance', () => {
    assert.equal(levenshtein('registr', 'register'), 1);
    assert.equal(levenshtein('abc', 'abc'), 0);
  });
  suite.test('cosine similarity of identical and disjoint vectors', () => {
    assert.approx(cosineSimilarity(new Map([['a', 1], ['b', 2]]), new Map([['a', 1], ['b', 2]])), 1, 1e-9);
    assert.equal(cosineSimilarity(new Map([['a', 1]]), new Map([['b', 1]])), 0);
  });
  suite.test('NER: mark, course code and attempt', () => {
    const a = nlp.analyze('I got 38% in COM 316 on my second attempt');
    assert.equal(entity(a, 'mark')[0].value, 38);
    assert.equal(entity(a, 'courseCode')[0].value, 'COM 316');
    assert.equal(entity(a, 'attempt')[0].value, 2);
  });
  suite.test('NER: course code written without a space (com316)', () => {
    assert.equal(entity(nlp.analyze('Is com316 offered?'), 'courseCode')[0].value, 'COM 316');
  });
  suite.test('NER: course alias resolves to a code', () => {
    assert.equal(entity(nlp.analyze('prerequisites for expert systems'), 'courseCode')[0].value, 'COM 316');
  });
  suite.test('NER: GPA', () => {
    assert.equal(entity(nlp.analyze('My GPA is 2.6'), 'gpa')[0].value, 2.6);
  });
  suite.test('NER: relative date, duration and semester', () => {
    assert.equal(entity(nlp.analyze('I missed the exam 5 days ago'), 'daysAgo')[0].value, 5);
    assert.equal(entity(nlp.analyze('academic leave for 2 semesters'), 'duration')[0].value, 2);
    assert.equal(entity(nlp.analyze('Can I register in semester 2'), 'semester')[0].value, 2);
    assert.equal(entity(nlp.analyze('muhula wa pili'), 'semester')[0].value, 2);
  });
  suite.test('negation scope: "I have not paid my fees"', () => {
    const a = nlp.analyze('I have not paid my fees');
    assert.equal(a.negations[0].cue, 'not');
    assert.ok(a.negations[0].scope.includes('paid') && a.negations[0].scope.includes('fees'));
  });
  suite.test('negation drives fact extraction (English)', () => {
    assert.equal(fact(nlp.analyze('I did not pay fees'), 'fee_cleared').value, false);
  });
  suite.test('negation drives fact extraction (Kiswahili morphology)', () => {
    assert.equal(fact(nlp.analyze('sijalipa ada'), 'fee_cleared').value, false);
  });
  suite.test('cue facts: missed exam because sick', () => {
    const a = nlp.analyze('I missed my exam because I was sick');
    assert.equal(fact(a, 'missed_exam').value, true);
    assert.equal(fact(a, 'valid_reason').value, true);
  });
  const intentCases = [
    ['Can I register for COM 316 this semester?', 'unit_registration'],
    ['What are the prerequisites for COM 316?', 'prerequisite_info'],
    ['Nimefeli COM 316, nifanye nini?', 'exam_route_advice'],
    ['Naeza do sup ya COM 316?', 'supplementary_exam'],
    ['I missed my exam because I was sick, can I get a special exam?', 'special_exam'],
    ['Can I take academic leave for 2 semesters?', 'academic_leave'],
    ['Can I transfer credits from another university?', 'credit_transfer'],
    ['How can I transfer credits from another university?', 'credit_transfer_guidance'],
    ['What happens if I fail my supplementary exam?', 'supplementary_guidance'],
    ['How do I apply for academic leave?', 'academic_leave_guidance'],
    ['What happens when I return from academic leave?', 'academic_leave_guidance'],
    ['What happens if I fail a prerequisite?', 'prerequisite_guidance'],
    ['Can I take a unit before passing its prerequisite?', 'unit_registration'],
    ['What is the pass mark?', 'gpa_threshold'],
    ['Hello', 'greeting'],
    ['asdfgh qwerty', 'unknown'],
  ];
  intentCases.forEach(([text, expected]) => suite.test(`intent: "${text}" → ${expected}`, () => assert.equal(nlp.analyze(text).intent.name, expected)));

  suite.test('language handling: code-switched Kiswahili + English', () => {
    const l = nlp.analyze('Nimekosa mtihani na sina evidence').language;
    assert.ok(l.codeSwitched, 'expected code switching'); assert.equal(l.primary, 'sw');
  });
  suite.test('language handling: Sheng is detected', () => {
    assert.includes(nlp.analyze('Naeza reg COM 316 sem hii?').language.languages, 'sheng');
  });
  suite.test('misspelling is corrected by edit distance', () => {
    const t = nlp.analyze('I want to registr COM 316').tokens.find((x) => x.text === 'registr');
    assert.equal(t.corrected, 'register');
  });
  suite.test('chunking: PP and VP chunks', () => {
    const a = nlp.analyze('can I register for COM 316');
    assert.ok(a.chunks.some((c) => c.type === 'PP' && c.text === 'for com 316'), 'PP chunk');
    assert.ok(a.chunks.some((c) => c.type === 'VP' && c.head === 'register'), 'VP chunk');
  });
  suite.test('dependency approximation: negated verb', () => {
    const a = nlp.analyze('I did not register COM 316');
    assert.ok(a.dependencies.some((d) => d.relation === 'neg' && d.dependent === 'not'));
    assert.ok(a.dependencies.some((d) => d.relation === 'dobj'));
  });
  suite.test('keyword extraction returns concept keywords', () => {
    assert.ok(nlp.analyze('I failed the supplementary exam').keywords.some((k) => k.term === 'supplementary'));
  });
  suite.test('empty and null input do not crash', () => {
    assert.equal(nlp.analyze('').intent.name, 'unknown');
    assert.equal(nlp.analyze(null).tokens.length, 0);
  });
  suite.test('engine tolerates missing intents data', () => {
    const empty = new NLPEngine({}, { courses: [] });
    assert.equal(empty.analyze('hello').intent.name, 'unknown');
    assert.ok(empty.loadWarnings.length > 0);
  });
  return suite.run();
}