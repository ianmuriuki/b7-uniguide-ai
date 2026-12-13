# UniGuide AI — University Academic Registry & Curriculum Regulation NLP Advisor
COM 316 Assignment 2, Group B, Case Study B7 (backend: NLP engine, knowledge base, expert system, explainability)

> **Status notice.** All rules, thresholds, clause IDs and course data are **illustrative samples**, not official Karatina University policy. They must be replaced with verified handbook content before the system is presented as authoritative.

## 1. Problem analysis
Students ask about unit prerequisites, supplementary and special examinations, retakes, academic leave, credit transfer and progression. The answers are scattered across long handbooks, depend on personal facts (marks, GPA, fees, completed units) and are asked in Kenyan English, Kiswahili and Sheng, often misspelled or incomplete. The system must (1) understand the question, (2) extract facts, (3) apply regulations, (4) resolve overlapping rules (special exam vs retake) and (5) explain the answer, admitting uncertainty rather than guessing.

## 2. Architecture
```
question ─► NLPEngine ─► AcademicAdvisor ─► InferenceEngine ─► Explainability ─► result
                              ▲  profile + catalogue      ▲ kb.json + regulations.json
                              └──────────── AFrameController (visualisation only)
```
- `NLPEngine.js`: language → structured analysis. No policy knowledge.
- `InferenceEngine.js`: generic backward chaining over JSON rules. No policy knowledge.
- `AcademicAdvisor.js`: the only public API; merges facts from profile, NLP, catalogue and user answers.
- `Explainability.js`: WHY / HOW / citations / uncertainty messages.
- `AFrameController.js`: reads `visualizationData`; never touches the engines.
Dependencies are one-directional (no circular imports).

## 3. NLP pipeline design
1. **Normalisation**: lower-casing, apostrophe removal, repeated-letter collapse, SMS abbreviations (`plz`, `cgpa`), phrase unification (`pre-requisite`).
2. **Tokenisation**: regex tokeniser keeping decimals (`2.6`), percentages (`38%`) and sentence boundaries.
3. **Stop-word filtering**: English + Kiswahili lists; negators, question words and ordinals are never dropped.
4. **Stemming/lemmatisation**: suffix-stripping English stemmer; rule-based Kiswahili verb analyser (subject prefix + tense + relative + root, e.g. `nimefeli` = ni+me+feli; `sijalipa` = si+ja+lipa → negated *pay*); lexicon lookup maps words in English, Kiswahili and Sheng to shared **concepts**.
5. **Spelling tolerance**: Levenshtein distance against the lexicon (distance ≤1 for short words, ≤2 for longer ones).
6. **Keyword/phrase extraction**: concept keywords weighted by IDF; noun-phrase and n-gram key phrases.
7. **NER** (regex + gazetteer): course codes (and names/aliases), GPA, marks, exam types, attempt number, relative dates, durations, semesters, year of study, credits, academic years.
8. **Negation detection**: NegEx-style window (4 content tokens, stopping at contrast words such as *but/lakini*) plus Kiswahili negative verb prefixes.
9. **Chunking & dependency approximation**: NP/VP/PP chunks; heuristic arcs `nsubj`, `neg`, `aux`, `dobj`, `prep_X`. This is an approximation, not a full parser.
10. **Intent classification**: score = 0.40·TF-IDF cosine (unigram+bigram concept features) + 0.20·keyword coverage + 0.30·phrase match + entity boosts. Below 0.22 → `unknown`; a runner-up within 0.06 flags ambiguity.
11. **Cue facts**: `factCues` in `intents.json` turn concept combinations plus negation into candidate facts with certainty (e.g. *not + paid + fees* → `fee_cleared = false`, CF 0.75).

## 4. Knowledge base design
- `kb.json`: 50 compound IF-THEN rules (`id`, `if[]`, `then`, `cf`, `priority`, `conflictGroup`, `policyRef`), goals, fact definitions (with clarifying questions), value labels and conflict-group strategies.
- `regulations.json`: policy **parameters** (pass mark, retake limit, …) and **clauses**. Rules reference parameters as `"$param.pass_mark"`, so thresholds change without touching rules or code.
- `courses.json`: sample catalogue (codes, credits, prerequisites, semesters).
- `intents.json`: lexicon, morphology data, negation cues, fact cues and intent definitions.
- Everything is marked `illustrative`; replacing policy means editing JSON only.

## 5. Inference architecture
Working memory holds input facts (`profile`, `nlp`, `context`, `user`; later sources override earlier ones) and derived facts. `InferenceEngine.infer(goal, facts)` creates a session and calls `prove(goal)`.

## 6. Backward chaining
`prove(fact)`: if the fact is known, return it; otherwise collect every rule concluding it, evaluate each rule (proving each condition's fact recursively), then aggregate. Conditions are evaluated in order and a failing condition stops the rule. A fact with no rules and no value becomes a **missing fact** (a clarifying question). An undefined `$param` becomes a **policy gap**. A cycle guard prevents infinite recursion. Every step is logged in `trace`.

## 7. Conflict resolution
When fired rules produce different values for one fact (e.g. `exam_route`: special vs supplementary vs retake), the engine uses the rule's conflict group strategy: **priority → specificity (number of conditions) → certainty**, with a tie margin. Special-versus-retake overlap is resolved by priority (illustrative clause `ILL-CNF-1`). If no criterion separates the candidates the fact stays **uncertain** and the user is referred to the Registrar. The winner's certainty is discounted by 25% of the strongest losing certainty. If a higher-priority rule is still waiting for missing facts, the result is **provisional**.

## 8. Certainty factors
Range [-1, +1]. Rule conclusion CF = rule CF × minimum condition CF. Several rules for the same value combine as `a + b(1−a)` (positive), `a + b(1+a)` (negative), or `(a+b)/(1−min(|a|,|b|))` (mixed). A negative CF on a boolean conclusion is evidence against it and is converted to the opposite value. Conditions need fact CF > 0.2. The advisor reports `certaintyFactor` (signed) and `confidence` = |CF| × (0.5 + 0.5 × intent confidence); results below CF 0.35 are reported as *uncertain*.

## 9. Explainable AI
`whyExplanation` states the rules, conditions and values behind the result; `howExplanation` narrates the backward-chaining steps and conflicts; `policyReferences` returns clause objects (flagged unverified/missing when applicable); `ruleChain`, `matchedRules`, `extractedFacts` (with source and evidence) and `visualizationData` feed the 3D HUD.

## 10. Limitations
- The sample policy is invented for demonstration; real regulations may differ in structure, not only in values.
- The dependency "parser" is heuristic; Sheng/Kiswahili coverage is a starter lexicon.
- NLP cue facts can be wrong (e.g. sarcasm, complex negation); user-confirmed facts override them.
- Only direct prerequisites are checked for registration; co-requisites and programme-specific rules are not modelled.
- Dates are handled as relative offsets (days ago), not calendar arithmetic.

## 11. Implementation overview
Pure ES modules, no dependencies, no backend. Serve statically (e.g. VS Code Live Server). Public API: `AcademicAdvisor.create()` and `answerStudentQuestion(question, profile, providedFacts, options)`. Tests: `tests/test-runner.html` (NLP suite, rules suite).

## 12. Items to verify against the official handbook
All `ILL-*` clauses and every value in `regulations.json → parameters`; rule logic in `kb.json` (especially special/supplementary/retake precedence); `courses.json` codes, credits, prerequisites and semesters; the GPA scale (4.0 vs 5.0).