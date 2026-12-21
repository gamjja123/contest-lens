# Devpost submission kit — ContestLens

> One project, several hackathons (all rules checked: projects built inside each event window).
> Built 2026-12-21 (KST). Live: https://gamjja123.github.io/contest-lens/
> Repo: https://github.com/gamjja123/contest-lens
> Demo video: https://youtu.be/hakmDEZ1lUQ

## Elevator pitch (60 chars-ish)
Paste a Korean contest notice → eligibility verdict, evidence, checklist, .ics calendar. Browser-only multi-agent pipeline (rule NLP + built-in TF-IDF kNN + optional BYO-key LLM).

## Short description (for Devpost "About the project", ~200 words)

**The problem.** People who enter contests and hackathons juggle dozens of notices at once. Deadlines, fees, "students only", "must attend the awards ceremony offline", required signatures — every notice hides its real constraints in prose. Missing one line costs hours of work or disqualifies an entry.

**What it does.** ContestLens is a browser-native multi-agent assistant for contest notices. Paste a notice and the Extractor agent pulls out the deadline, fee, prize, eligibility flags, submission channels, required documents, media specs and offline-attendance requirement — each with a confidence score and the exact evidence sentence. TrackClassifier (TF-IDF character 2-grams + weighted kNN, trained on 56 bundled public contests) predicts the track. DuplicateGuard checks whether you already track a similar contest. EligibilityJudge compares every requirement with your profile and returns 참가 가능 / 확인 필요 / 제외 권장 with rule-by-rule findings. ChecklistPlanner turns the requirements into a to-do list and an .ics file with D-1 and 2-hour-before alarms.

**How AI is used.** A deterministic Korean rule-based NLP extractor, an in-browser ML classifier, similarity-based dedupe, and an optional LLM Interpreter (OpenAI-compatible / Gemini, bring your own key) that re-reads the notice in JSON mode and merges over the rule result — if the key is missing or the call fails, everything still works.

**Why it matters.** It turns a 20-minute notice quadruple-check into a 5-second paste, and never says "pass" when it is not sure.

## Built-with
`javascript`, `es-modules`, `nlp`, `tfidf`, `knn`, `llm`, `google-gemini`, `openai-api`, `github-pages`

## "How we built it"
- Pure ES-module front end (no framework, no build step) so it deploys to GitHub Pages as static files.
- `engine/extractor.js`: context-scored date resolver (full / M월 D일 / M.D), fee & prize parsers, eligibility lexicon with negation, deliverable & constraint taggers, offline-attendance detector with negation.
- `engine/classifier.js`: TF-IDF char 2-grams + weighted kNN trained at load time on `data/radar.json`.
- `engine/duplicate.js`: Jaccard bigram + containment + host bonus.
- `engine/judge.js`: profile-driven rule engine → verdict, fit score, evidence findings.
- `engine/planner.js`: requirement → checklist mapping, `.ics` with VALARMs.
- `engine/llm.js`: JSON-schema prompt for Gemini / OpenAI-compatible endpoints; failure falls back to rule output.
- `engine/pipeline.js`: orchestrator with per-agent trace & timing.
- `tests/`: 63 in-browser assertions + Playwright UI smoke test.

## Challenges
- Korean dates are messy: ranges (`2026.12.01 ~ 2027.01.31 24:00`), `M월 D일`, `M.D` with year rollover, `N시` times. Solved with candidate collection + context scoring + tie-break to the latest date.
- "개인 또는 팀" must not be read as team-required; "온라인 심사" must cancel a naive offline keyword. Negation-aware rules with evidence.
- Making an agent that is honest: unknown → `확인 필요`, never a silent pass.

## What we learned
Small, auditable agents beat a black-box prompt: judges and users can see each step's timing, summary and the exact sentence each field came from.

## What's next
OCR for image-only posters, batch analysis, calendar sync, English notice support, browser extension capture.

## AI disclosure
Code drafting/review was assisted by an AI coding assistant; the product uses the AI/ML components described above. No third-party runtime libraries.

---

## Per-hackathon track & answers

| Hackathon | Deadline (KST) | Track / category | Notes |
|---|---|---|---|
| **ForgeHacks December 2026** | 2026-12-28 02:00 | **Open Innovation** (also fits AI + Education) | Solo; built 12/21 during event window (12/20–27). Needs public GitHub repo + 3-min YouTube demo + write-up. |
| **GenHacks** | 2026-12-27 07:00 | **AI, Agentic Systems, Cybersecurity, and Dev Tools** | Built during event window (Nov 1–Dec 26). Demo video ≤3 min on YouTube (embedding on) + public code link. |
| **SLAY HACKS** | 2026-12-26 07:00 | AI / intelligent agents / productivity | Repo + demo + screenshots + AI implementation description. |
| **Zyrelyx Global AI Hackathon** | 2026-12-31 12:15 | Autonomous agents / tool-augmented reasoning | Live deployment + repo + technical walkthrough video + architecture & setup summary (docs/ARCHITECTURE.md). |
| **Syntax Hacks 2026** | 2027-01-18 07:00 | Open Ended | Live link + public code link + video (optional but recommended) + description. |
| **ConstructEd 2026** | 2026-12-29 14:45 | Machine Learning/AI Workflow (education: learning to judge eligibility & plan) | Only project write-up required; repo/prototype/video optional. |

### ForgeHacks answer — "If you built on an existing project, what you added during the hackathon"
Built from scratch on 2026-12-21 (all files new): extractor, classifier, duplicate guard, judge, planner, LLM adapter, pipeline, UI, dataset export and tests.

### Zyrelyx "Architecture & Setup Summary"
See `docs/ARCHITECTURE.md` — system design, model/tool integrations, error/edge-case handling, how to run and test.

## Demo video script (≤ 3 min)

1. **0:00–0:20 Problem** — 56 contests open; notices differ; one hidden line ("오프라인 참석 필수", "팀 필수", "참가비 3만 원") changes the decision.
2. **0:20–0:45 Paste a notice** — load 예시 1, press 요강 판독하기; verdict `참가 가능`, fit score, trace strip.
3. **0:45–1:20 Evidence table** — deadline 2027-01-15 18:00 / fee 무료 / prize 500만 / docs / signature; point out evidence spans & confidence.
4. **1:20–1:40 Excluded example** — 예시 2: 오프라인 필수 + 팀 필수 → `제외 권장`, blocks listed.
5. **1:40–2:00 Check requested example** — 예시 7: 5,000원 → `확인 필요`, fee-small warn.
6. **2:00–2:20 ML + duplicate** — track label with neighbors; 예시 8 NEXMUSE → duplicate 100%.
7. **2:20–2:40 Checklist + .ics** — tick items, download .ics; radar tab (56, D-day badges).
8. **2:40–3:00 Architecture & AI** — five agents + optional LLM; runs with no key; docs/ARCHITECTURE.md; next steps.
