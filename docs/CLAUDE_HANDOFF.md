# UniGuide AI Technical Handoff

## Project objectives

This is Case Study B7 for COM 316: University Academic Registry & Curriculum Regulation NLP Advisor. The deliverable is a client-side NLP and backward-chaining expert system with a demonstrable A-Frame 3D advising environment.

## Assignment requirements

The implementation uses:

- A custom ES6+ NLP pipeline: normalization, tokenization, English and Kiswahili morphology, stop words, NER, TF-IDF/cosine intent scoring, chunks and dependency approximations
- 50 declarative production rules in `knowledge/kb.json`
- Certainty factors, backward chaining, conflict groups and policy gaps
- Separate NLP, inference, explanation and A-Frame modules
- Custom A-Frame components for first-person campus movement and the reasoning HUD
- Live chat and the physical kiosk both call the same `AcademicAdvisor`
- A walkable campus/building; course prerequisites remain a separate academic view

## File responsibilities

- `app.js`: UI state, navigation, chat, mock/live adapter
- `index.html`: application shell and A-Frame scene
- `style.css`: responsive interface
- `js/NLPEngine.js`: NLP pipeline
- `js/InferenceEngine.js`: backward chaining
- `js/AcademicAdvisor.js`: API orchestration
- `js/Explainability.js`: WHY/HOW and citations
- `js/BilingualAdvisor.js`: response localization
- `js/AFrameController.js`: scene and HUD integration
- `knowledge/*.json`: intents, courses, regulations and rules
- `tests/*.js`: NLP and expert-system suites
- `docs/*.md`: report, tests and usage documentation

## Completed

- 50 knowledge-base rules; validation is performed at engine construction
- English, Kiswahili and Sheng concept data plus edit-distance correction
- Course code, alias, mark, GPA, date, duration, semester and attempt NER
- Negation scope and cue facts
- Intent ranking and ambiguity reporting
- Recursive backward chaining and rule-chain traces
- Priority/specificity/certainty conflict resolution
- Missing-fact and undefined-policy handling
- WHY/HOW explanations
- Separate course prerequisite tree
- Live and mock application modes
- Browser test runner
- A locally vendored A-Frame 1.5 runtime
- Lazy scene initialization after the Academic Explorer becomes visible
- Walkable campus and connected Academic Registry rooms
- Pointer-lock first-person controls, collision bounds and interactive doors
- Physical kiosk wired to the existing advisor
- Live NLP/inference/WHY/HOW reasoning HUD

## Outstanding and verification items

- Replace every illustrative ILL-* rule and numeric threshold with verified handbook clauses
- Replace the 20-course sample catalogue with the official curriculum
- Confirm GPA scale and academic progression thresholds
- Confirm supplementary, special-exam and retake precedence and deadlines
- Confirm academic-leave, credit-transfer and registration procedures
- Verify Kenyan English, Kiswahili and Sheng examples against actual student usage
- Validate NER and intent behavior in a browser with the included test runner
- Verify pointer lock, collision, each room traversal, doors, kiosk proximity, speech narration and guided tour in a WebGL browser

## 3D initialization diagnosis

The original controller attempted to inspect `scene.renderer` and configure rendering during startup even though the scene was inside a hidden view and could still be waiting for A-Frame's `loaded` event. That made scene readiness, WebGL context availability and viewport dimensions dependent on timing. The external A-Frame CDN script was also an avoidable startup dependency.

The fix is to:

- load `vendor/aframe.min.js` locally
- wait for A-Frame `loaded`
- wait until the scene has a measurable viewport
- verify a renderer/WebGL context before constructing the world
- initialize lazily when the Academic Explorer is opened
- retry initialization when that view becomes visible
- expose a real fallback only if readiness or WebGL remains unavailable

## Known limitations

- Dependency parsing is a heuristic, not a full grammar parser
- Relative dates are offsets rather than calendar-date arithmetic
- Direct catalogue prerequisites are checked; co-requisites and program-specific exceptions require more facts
- Live mode disables advisor decisions if a required knowledge file cannot load
- The 3D fallback remains available when WebGL/A-Frame is unavailable
- The sample scene and course relationships are demonstration data, not verified Karatina curriculum
- Final visual inspection requires a browser with WebGL support
- The 3D registry is procedural geometry using A-Frame's bundled Three.js instance; no third-party architectural assets are included

## Testing

Start a static server:

```bash
cd /home/iann/mYprojecTs/b7-uniguide-ai
python3 -m http.server 4173 --bind 127.0.0.1
```

Open `http://127.0.0.1:4173/tests/test-runner.html`. Also test realistic questions through the chat in live mode.

## Verified application coverage

- Dashboard, AI Assistant, Course Prerequisites, Examination Regulations, Academic Progression, Academic Leave, Credit Transfer, 3D Academic Explorer and Settings are present and routed in `app.js`.
- Live NLP/advisor smoke coverage has been run for prerequisite, supplementary, special, progression, academic-leave, credit-transfer and unknown-query scenarios.
- All 50 rules remain available and pass knowledge-base construction validation.
- Procedural guidance routes now distinguish “how/what/requirements” questions from eligibility decisions.
- Earlier UI browser checks covered the previous course-graph version only; they do not verify the current walkable environment.
- Browser smoke checks confirmed scene startup, the gate-sign mesh, 13 doors, all 16 tour stops, sampled collision-clear route segments, subtitles and the tour control buttons. The integrated browser had no available speech voices and reported `synthesis-failed`; audible narration is not confirmed.

## Walkable campus implementation status

- Implemented: campus gate with physical Karatina University signage, lobby/reception, corridor, registry, admissions, examinations, student affairs, advising, dean and staff offices, computer lab, library, lecture room, student common area, furniture and physical room signs.
- Implemented: custom A-Frame components using A-Frame's bundled Three.js renderer, pointer-lock controls, WASD, object collision bounds, animated doors and a data-configured, collision-aware guided-tour route.
- Implemented: kiosk interaction is proximity gated and submits through the existing `UniGuideAdapter` and live advisor.
- Implemented: speech narration and matching subtitles use browser SpeechSynthesis where available, with adjustable rate, pause/resume, next/previous, replay and stop controls. Room descriptions are explicitly illustrative, not official university policy.
- Limitation: this is a procedural architectural prototype, not a photorealistic campus. No licensed external GLB assets or Blender models are included.
- Still requires user-driven verification: pointer-lock movement, walking through every doorway, collision response during manual movement, kiosk interaction and audible speech in a browser with available voices.

## Assignment compliance checklist

- PASS: client-side NLP pipeline
- PASS: 50 declarative production rules
- PASS: certainty factors and backward chaining
- PASS: explicit conflict resolution
- PASS: WHY/HOW explanation generation
- PASS: custom A-Frame components are registered
- PASS: live A-Frame result integration
- PASS: reasoning HUD populated from result data
- PASS: kiosk query handler submits to the actual advisor
- PASS: course prerequisite relationships remain in the separate academic view
- PARTIAL: campus asset fidelity and browser-tested room traversal

## Implementation priorities

1. Obtain and annotate authoritative handbook sources
2. Replace only JSON policy values and clause references
3. Expand course facts from the verified curriculum
4. Run the browser suites and add only scenarios that expose real bugs
5. Exercise the 3D HUD and prerequisite tree with realistic queries
