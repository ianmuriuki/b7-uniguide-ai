# UniGuide AI — Test Cases

Run `tests/test-runner.html` through a static server (e.g. VS Code Live Server). Sample policy values used below are illustrative: pass mark 40, supplementary minimum 35, retake limit 2, special-exam report deadline 14 days, max credits 24, minimum progression GPA 2.0.

## A. NLP test cases
| ID | Input | Expected |
|---|---|---|
| N1 | `PLZ  can't pay FEES!!` | normalised `please cannot pay fees!!` |
| N2 | `My GPA is 2.6.` | tokens `my, gpa, is, 2.6` |
| N3 | `What is the pass mark?` | `the` = stop word, `what` kept |
| N4 | `registering / failed / courses` | stems `register / fail / course` |
| N5 | `nimefeli` | root `feli`, concept *fail*, not negated |
| N6 | `sijalipa` | concept *pay*, negated |
| N7 | `I got 38% in COM 316 on my second attempt` | mark 38, course `COM 316`, attempt 2 |
| N8 | `Is com316 offered?` | course `COM 316` |
| N9 | `prerequisites for expert systems` | course `COM 316` (alias) |
| N10 | `I missed the exam 5 days ago` | daysAgo 5 |
| N11 | `leave for 2 semesters` / `muhula wa pili` | duration 2 / semester 2 |
| N12 | `I have not paid my fees` | negation cue `not`, scope `paid, fees` |
| N13 | `sijalipa ada` | fact `fee_cleared = false` |
| N14 | `Nimekosa mtihani na sina evidence` | code-switched, primary language `sw` |
| N15 | `Naeza reg COM 316 sem hii?` | languages include `sheng` |
| N16 | `I want to registr COM 316` | `registr` corrected to `register` |
| N17 | ten intent sentences (registration, prerequisites, route advice, supplementary, special, leave, transfer, threshold, greeting, gibberish) | matching intents; gibberish → `unknown` |
| N18 | empty string, `null`, missing intents file | no crash; intent `unknown`; load warning recorded |

## B. Expert-system test cases
| ID | Facts | Goal | Expected |
|---|---|---|---|
| E1 | prerequisites, fees, window, offering OK; 18 credits | registration | eligible; R08 fires before R07; CF ≈ 0.855 |
| E2 | fees not cleared | registration | ineligible via R03 (negative-CF rule converted to "false") |
| E3 | prerequisites missing + waiver granted | registration | eligible; waiver rule (priority 80) beats prerequisite rule (70); CF discounted |
| E4 | mark 30, valid documented absence reported in time | exam route | **special** wins over retake by priority |
| E5 | same, no supporting evidence | exam route | retake (special rejected by R21) |
| E6 | mark 38, first attempt | supplementary | eligible (R12) |
| E7 | no facts | supplementary | not decided; asks for mark and attempt |
| E8 | `pass_mark` removed from regulations | supplementary | not decided; `unknownPolicies` contains `pass_mark` |
| E9 | two equal-priority, equal-specificity rules with close CFs | custom goal | `uncertain`, decidedBy `tie`; with a large CF gap decidedBy `certainty` |
| E10 | semesters completed 0, valid reason, not medical | leave | ineligible via R36 (negative CF) |
| E11 | semesters completed 0, valid reason, medical | leave | eligible; R37 beats R36 by priority |
| E12 | recognised institution, transcript, 65%, 3 years old, 20% of credits | credit transfer | eligible (R38); with unit age 8 years → ineligible (R42) |
| E13 | GPA 1.5 / GPA 0.8 with 2 probation semesters | progression | `academic_probation` / `discontinuation_review` (R48 wins by priority) |
| E14 | mark 38, first attempt, `missed_exam` unknown | exam route | **provisional** supplementary; asks `missed_exam` because higher-priority R29 is pending |
| E15 | unknown clause ID `ILL-NOPE` | explainability | reference flagged `missing: true`, `verified: false` |
| E16 | `combineCF(0.6,0.5)`, `(-0.6,-0.5)`, `(0.6,-0.4)` | CF maths | 0.8, −0.8, 0.333 |

## C. End-to-end functional test cases (AcademicAdvisor API)
| ID | Question / profile | Expected |
|---|---|---|
| F1 | "Can I register for COM 316?" with completed COM 211, MAT 211, fees cleared, 15 credits | `eligible`, `eligible === true` |
| F2 | "Can I register COM 316? I have not paid fees" (profile says fees cleared) | `ineligible`; text overrides profile; `ILL-REG-3` cited |
| F3 | same question, no completed courses | `ineligible`; all prerequisites listed as not completed |
| F4 | "I missed my exam 5 days ago because I was sick and I have a hospital letter, can I get a special exam?" | intent `special_exam`, `eligible` |
| F5 | failed COM 316 with 30%, valid documented absence, "Special exam or retake?" with `intentOverride: 'exam_route_advice'` | outcome `special`; at least one conflict reported |
| F6 | "What are the prerequisites for COM 316?" | `information`; tree includes COM 211, MAT 211, COM 121, COM 112 |
| F7 | "Can I proceed to next year? My GPA is 1.5" | outcome `academic_probation`, `ineligible` |
| F8 | result shape | every field of the agreed API is present |

## D. Failure and ambiguity scenarios
| ID | Scenario | Expected |
|---|---|---|
| X1 | "Can I register for this unit?" (no course code) | `uncertain`; asks for the course code |
| X2 | "asdf qwerty zxcv" | `uncertain`, intent `unknown`; example questions suggested |
| X3 | "Can I do supplementary?" with empty profile | `uncertain`; asks for the mark |
| X4 | Regulation parameter missing from `regulations.json` | `uncertain`; names the undefined parameter |
| X5 | Conflicting rules with equal strength | `uncertain`; referred to the Registrar |
| X6 | Knowledge files fail to load (404 / invalid JSON) | no crash; load warnings; `uncertain` answers |
| X7 | Course code not in catalogue (e.g. COM 999) | warning that the course is not in the sample catalogue; catalogue checks skipped |
| X8 | Two close intents (e.g. special vs route advice) | answer given with an ambiguity note in `suggestions` |
| X9 | Weak evidence (decided but CF below 0.35) | reported as `uncertain` with a "weak evidence" message |
| X10 | Misspelling ("registr", "supplementry") | corrected by edit distance; correction mentioned in suggestions |
| X11 | Empty question | `uncertain`; asks the user to type a question |