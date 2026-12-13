# B7 UniGuide AI

UniGuide AI is a browser-based academic advising prototype for **COM 316: Artificial Intelligence and Expert Systems** (Case Study B7). It combines custom NLP, backward-chaining inference and an interactive A-Frame 3D campus view.

> The supplied course data, thresholds and ILL-* clauses are illustrative, not verified Karatina University policy. Confirm decisions with the Academic Registry or current official handbook.

## Technologies

- HTML5, CSS and vanilla JavaScript ES modules
- Custom browser-native NLP; no cloud NLP or backend
- JSON declarative knowledge base
- Custom forward/backward facts and MYCIN-style certainty factors
- A-Frame 1.5 with its bundled Three.js instance for a walkable 3D environment

## Architecture

```text
Question
  -> NLPEngine: normalize, tokenise, stem, NER, chunks, TF-IDF/intent
  -> AcademicAdvisor: merge NLP/profile/user facts
  -> InferenceEngine: backward chaining and conflict resolution
  -> Explainability: WHY/HOW, clauses and uncertainty
  -> app.js + AFrameController: chat UI and interactive campus
```

Responsibilities:

- `js/NLPEngine.js` - language processing and entity/fact extraction
- `js/InferenceEngine.js` - backward chaining, certainty factors and conflicts
- `js/AcademicAdvisor.js` - public orchestration API
- `js/Explainability.js` - explanations and policy citations
- `js/AFrameController.js` - A-Frame scene, procedural registry, first-person movement, collision, doors and kiosk
- `js/campus-tour.js` - guided-tour locations, collision-aware route waypoints and illustrative narration
- `knowledge/kb.json` - 50 illustrative production rules
- `knowledge/regulations.json` - policy parameters and regulation text
- `knowledge/courses.json` - sample course catalogue
- `knowledge/intents.json` - intent, lexicon and morphology data

## Run

From the repository root:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Open `http://127.0.0.1:4173/`.

Live mode is the default. Mock mode is available under **Settings**. The live mode requires all JSON knowledge files to load successfully.

A-Frame is vendored in `vendor/aframe.min.js`, so 3D startup does not depend on the A-Frame CDN. The Academic Explorer initializes only when first opened, waits for the scene and canvas to become ready, and reports an honest fallback if WebGL is unavailable.

## Test

Serve the project, then open:

- `http://127.0.0.1:4173/tests/test-runner.html`

The runner executes `tests/nlp-tests.js` and `tests/rules-tests.js`. JavaScript syntax can also be checked with:

```bash
node --check app.js
for f in js/*.js tests/*.js; do node --check "$f" || exit 1; done
```

## Main features

- English, Kiswahili and Sheng lexical variations
- Course codes, marks, GPA, attempts, dates and durations
- 50 backward-chaining rules and explicit conflict strategies
- Missing-fact, policy-gap and tie/ambiguity handling
- WHY/HOW explanations and an in-Explorer live advisor reasoning panel
- Separate course prerequisite tree in the academic interface
- Physical KARATINA UNIVERSITY entrance signage and one connected building with reception, registry, admissions, examinations, student affairs, advising, dean and staff offices, computer lab, library, lecture room and student common area
- Pointer-lock first-person controls, WASD movement, collision bounds, clickable animated doors and physical room signs
- Configurable guided campus tour with route narration, subtitles, English voice selection, speed adjustment, pause/resume, next/previous, replay and stop; captions remain available when speech synthesis is unavailable
- Physical UniGuide kiosk uses the same live NLP and backward-chaining advisor as the chat
- Reasoning panel displays the query, NLP tokens/entities/intent, inference rules/missing facts/conflicts and final decision

## Current status

- Implemented as a client-only demonstration
- The inference and NLP engines are complete and tested by the included suites
- University policy, course prerequisites and clauses remain unverified until replaced with official sources
- A genuinely unavailable WebGL context shows the explicitly labelled fallback; it does not falsely claim 3D is running
- Browser smoke checks confirmed scene startup, the gate-sign mesh, 13 room/entrance doors, 16 tour stops, collision-clear sampled route segments, subtitles, and the tour start/pause/resume/next/replay/speed/stop controls
- The integrated browser exposed SpeechSynthesis but returned no voices and reported `synthesis-failed`; audible narration is therefore not verified in this environment, while subtitles remain available
- Every navigation view exists and is wired to the shared interface
- The Academic Explorer uses procedural Three.js geometry and local textures/signage; no external GLB assets have been added
- The environment is an architectural prototype, not a photorealistic or officially branded Karatina University model
- Tour narration is illustrative and does not state verified Karatina University policy or operational details
- Pointer-lock movement, walking through every doorway, collision response to manual movement and full kiosk interaction still need a user-driven WebGL check
