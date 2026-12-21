# ContestLens — Architecture & Setup Summary

## 1. System overview

ContestLens is a **browser-native multi-agent pipeline**. There is no backend, no build step, and no external runtime dependency: `index.html` loads `app.js` as an ES module, which imports the agents under `engine/` and the public dataset under `data/`.

```
index.html / app.js   ← UI, state (localStorage/sessionStorage), rendering
engine/pipeline.js    ← orchestrator + trace + priority scoring
engine/extractor.js   ← Extractor agent (rule-based Korean notice reader)
engine/llm.js         ← optional LLM Interpreter adapter (OpenAI-compatible / Gemini)
engine/classifier.js  ← TrackClassifier (TF-IDF char 2-grams + weighted kNN)
engine/duplicate.js   ← DuplicateGuard (Jaccard bigram similarity + containment)
engine/judge.js       ← EligibilityJudge (profile rule engine + fit score)
engine/planner.js     ← ChecklistPlanner (checklist + .ics generator)
engine/text.js        ← shared normalization/date/format helpers
data/radar.json       ← 56 public contest records (no personal data)
data/samples.js       ← demo notices used in the UI and tests
tests/test.html       ← in-browser engine assertions
tests/run_tests.py    ← headless Playwright runner + UI smoke test
```

## 2. Agent contracts

### 2.1 Extractor (`extractNotice(raw, { now })`)

Input: notice text. Output: `{ fields, meta }` where each field is `{ value|text, confidence, evidence }`.

| Field | Type | Method | Edge cases handled |
|---|---|---|---|
| `title` | `{value, confidence, evidence}` | first early line containing contest keywords | strips bullets; falls back to first line at low confidence |
| `host` | `{value, confidence, evidence}` | `주최/주관/운영` prefix regex | `미확인` + low confidence when absent |
| `deadline` | `{value: 'YYYY-MM-DD', time: 'HH:MM', text, confidence, evidence, candidates}` | collects full dates, `M월 D일`, `M.D / M/D`; context-scored (±32 chars for 마감/까지/제출/접수/기간); resolves year; picks time near the date | "24:00" → "23:59"; "N시" → HH:00; missing time → 23:59; past dates roll to next year |
| `fee` | `{value: 0 \| KRW \| null, label, confidence, evidence}` | explicit `참가비 무료/없음`, `참가비 N원`, `N만 원`, fallback "무료 참가" | distinguishes "무료" from "참가비 5,000원" |
| `prize` | `{amountKRW, usd, text, confidence, evidence}` | KRW units (억/천만/만/원) near prize keywords; USD `$N` | returns max amount; keeps original summary text |
| `eligibility` | flags `studentOnly, studentAllowed, openToAll, minAge, teamRequired, teamAllowed, regionLimited` + evidence[] | Korean lexicon + context windows (e.g. "학생만", "누구나", "개인 또는 팀", "만 N세 이상", "재학생 대상") | "개인 또는 팀" never sets teamRequired; `누구나` cancels studentOnly |
| `deliverables` | `{channels[], docs[], media[], constraints[], signature}` | channel keywords (이메일/구글폼/네이버폼/홈페이지/방문), doc lexicon, media formats, numeric constraints | de-duplicated tags; constraint strings keep the matched spec |
| `offline` | `{required: true\|false\|null, evidences[], negated}` | required patterns (오프라인/대면/집체 + 필수/의무/참석, 시상식 참석) vs negation patterns (온라인 심사/비대면/참석 필수 아님) | `null` when unknown → judge warns rather than guesses |

### 2.2 LLM Interpreter (`llmExtract`, `mergeLLM`)

- Provider: `gemini` (`generateContent`, `responseMimeType: application/json`) or any OpenAI-compatible `/chat/completions` with `response_format: json_object`.
- Prompt asks for a fixed JSON schema (`title, host, deadline, feeKRW, prizeText, eligibility{...}, deliverables{...}, offlineRequired, notes`), forbids guessing (`null` when not stated), normalizes dates to `YYYY-MM-DD HH:MM`.
- Merge policy: LLM fills missing/low-confidence rule fields and can set booleans; rule evidence is preserved and annotated `· LLM 판독`. Optional constraint list and channels from rules are kept when LLM returns empty arrays.
- Failure policy: any HTTP/JSON error is caught by the pipeline; `llmError` is surfaced in a toast and the rule result is used unchanged. The trace records the agent as `error`.

### 2.3 TrackClassifier (`TrackClassifier`)

- Normalization: 6 labels (`아이디어·정책`, `AI 영상·숏폼`, `AI 이미지·콘텐츠`, `AI 음악`, `네이밍·슬로건`, `해커톤`).
- Features: character 2-grams over `title + track + host`, TF (`1+log tf`) × IDF (`log((1+N)/(1+df))+1`), L2-normalized.
- Model: cosine similarity to all 56 training records; weighted vote over the top-5 neighbours (`w = score²`).
- Output: `{label, confidence, neighbors[3], votes}`.
- The training data is loaded from `data/radar.json` at page load, so the model is always reproducible from the repo.

### 2.4 DuplicateGuard (`duplicateCheck(input, dataset)`)

- Title similarity: exact match → 1.0; containment (≥6 chars compact) → 0.92; otherwise Jaccard similarity of character-2-gram sets.
- Host similarity bonus (+0.15) when host bigram Jaccard > 0.5.
- Thresholds: ≥0.55 `duplicate`, ≥0.3 `similar`, else `new`.

### 2.5 EligibilityJudge (`judgeEligibility(fields, profile, now)`)

Profile: `{job, education, student, individualOnly, maxFee, allowOffline, age, region, preferredTracks}`.

| Rule code | Level | Condition |
|---|---|---|
| `offline` | block / ok | `offline.required === true` and `!profile.allowOffline` |
| `offline` | ok | `offline.required === false` |
| `offline-unknown` | warn | unknown |
| `fee` | ok | `fee.value === 0` or `≤ maxFee` |
| `fee-small` | warn | `0 < fee ≤ 10,000` (needs explicit approval) |
| `fee-high` | block | `fee > 10,000` |
| `fee-unknown` | warn | fee missing |
| `student` | ok / block | `studentOnly` with/without `profile.student` |
| `open` | ok | `openToAll` |
| `age` | ok / block | `minAge` vs `profile.age` |
| `team` | block | `teamRequired && individualOnly` |
| `team` | ok | `teamAllowed` |
| `region` | warn | `regionLimited` |
| `deadline` / `deadline-soon` / `deadline-passed` / `deadline-unknown` | ok / warn / block / warn | compared to `now` |
| `signature` | ok | signature requirement noted |

Verdict: any `block` → `blocked`; else any `warn` → `check`; else `eligible`. Fit score = `100 − 55×blocks − 12×warns`, clamped 0–100. The judge never upgrades an unknown to a pass.

### 2.6 ChecklistPlanner (`buildChecklist`, `buildICS`)

- Requirements → tasks mapping (channels, docs, media, constraints) plus universal tasks (re-read notice, set D-2/D-1 alarm, archive confirmation screenshot).
- `.ics`: floating local time `DTSTART` at the deadline, 30-minute block, two `VALARM`s (−P1D, −PT2H), escaped description, URL field when provided.
- Checklist items are interactive (checkbox state in memory and reflected in the progress counter).

### 2.7 Orchestrator (`ContestLensPipeline.analyze`)

- Runs each agent in order inside a `step()` wrapper that records `{agent, status: ok|error|skipped, ms, summary}` — the UI renders this as the trace strip and JSON.
- Priority score: preferred-track bonus +15, prize bonus up to +20, urgency +10/+5 for D≤3/D≤7, −10 for `check`, 0 for `blocked`.
- Errors: empty input throws a user-visible message; LLM errors are non-fatal.

## 3. State, privacy, guardrails

- **localStorage**: profile (editable), analysis history (last 8), radar marks. **sessionStorage**: optional LLM config (cleared on tab close).
- No notice text, profile, or key is sent to any server we operate (there is none). Only when LLM mode is enabled is the notice text sent directly to the chosen provider.
- The bundled dataset contains public contest metadata only (title, host, track, prize, fee, deadline, deliverable, URL).
- Guardrail: the verdict and evidence are always displayed together; `확인 필요` is used whenever evidence is missing; blocks are never auto-overridden.

## 4. Setup / run / test

```bash
# run locally (any static server)
python3 -m http.server 8080

# headless tests (Chromium via Playwright; no Node.js needed)
python3 tests/run_tests.py
```

Deploy: static files on GitHub Pages (`main` branch root). No build, no secrets in the repo.

## 5. Test coverage

`tests/test.html` runs 63 assertions across:
- Extractor: deadlines/times (including `24:00`, minute forms), fees (free / 5,000 / 30,000), prizes (KRW max, USD), eligibility flags (students-only, team, age, open-to-all), deliverables (channels, docs, media, signature), offline detection and negation.
- Judge: eligible/check/blocked verdicts, offline & team & fee blocks, small-fee warn, profile variation (student false → blocked), past-deadline block.
- Classifier: exact-title predictions for 3 tracks, confidence range, neighbour list.
- DuplicateGuard: exact duplicate flagged, new title not flagged.
- Planner: `.ics` structure (VCALENDAR/VEVENT/2 VALARMs, DTSTART format), checklist size.
- Pipeline: end-to-end verdict, 6-step trace, skipped-LLM step, classification, priority, blocked sample.

`tests/run_tests.py` also smoke-tests the real UI: 56 radar rows rendered, sample analysis produces a verdict title, zero uncaught page errors.
