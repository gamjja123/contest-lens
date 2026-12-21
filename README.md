# ContestLens — 공모전 요강 판독 에이전트 (Contest Notice Reader Agent)

> Paste a Korean contest notice → get eligibility verdict, evidence-grounded extraction, a checklist, and a calendar deadline — all in the browser, with no server and no API key required.

**Live demo:** https://gamjja123.github.io/contest-lens/  
**Demo video (1:43, Korean narration):** https://youtu.be/hakmDEZ1lUQ  
**Tags:** `ai`, `agents`, `nlp`, `web`, `productivity`, `education`

---

## 1. The problem

Students and job-seekers juggle dozens of contests, hackathons, and grants at once. Every notice has a different layout and sneaks its real constraints into long prose:

- "Is this one free?" — buried in a footnote
- "Do I have to attend an offline awards ceremony?" — one line in a schedule table
- "Is this students-only?" — a phrase in the eligibility section
- "Did I already apply to this?" — spread across browser tabs, email, and memory

Missing one line wastes hours of work or gets an entry disqualified. The person this was built for manages **56 active contests** by hand (deadlines, fees, eligibility, deliverables) — and still misses details.

## 2. What ContestLens does

1. **Extractor agent** — reads a notice (Korean prose) and pulls out:
   - deadline (date + time, normalized)
   - entry fee (0 for free / KRW amount)
   - prize (top KRW/USD amount + summary)
   - eligibility flags (students-only? age limit? team required? region/school limited? open to all?)
   - submission channels & required documents & media formats & constraints (size, length, resolution, signature…)
   - offline attendance requirement
   - Each field carries a **confidence score** and the **evidence span** it was read from.
2. **LLM Interpreter (optional, bring your own key)** — an OpenAI-compatible or Google Gemini JSON-mode call that re-reads the notice and merges into the rule extraction. Without a key, the built-in engine handles everything; if the call fails, the pipeline falls back to the rule result and reports the error.
3. **TrackClassifier (built-in ML)** — TF-IDF over character 2-grams + weighted kNN, trained on the bundled 56-contest public dataset. Predicts the contest track (e.g. `AI 영상·숏폼`, `아이디어·정책`, `해커톤`) with confidence and nearest neighbours.
4. **DuplicateGuard** — compares the notice title (and host) against the bundled dataset using Jaccard bigram similarity + containment, and flags `중복 가능성 높음` / `유사 공고 있음` / `신규 공고`.
5. **EligibilityJudge** — applies the user's profile (job, enrolled student, individual-only, max fee, offline allowed, age, region, preferred tracks) and produces a **verdict** (`참가 가능` / `확인 필요` / `제외 권장`), a fit score, and rule-by-rule findings with evidence.
6. **ChecklistPlanner** — builds a requirement-driven checklist (application form, signature, AI-use disclosure, video specs, email subject rules…) and an **`.ics`** calendar file with D-1 and 2-hour-before alarms.
7. **Radar tab** — searchable/sortable view of the bundled public contest dataset with D-day badges and local-only star/done marks.
8. **Pipeline trace** — every agent, its timing, and its summary are shown as a trace strip (and as JSON) so the user can see how the verdict was reached.

## 3. Architecture

```
Notice text (pasted)
      │
      ▼
┌──────────────────────────────┐
│ 1. Extractor agent           │  regex + Korean lexicon, evidence spans, confidence
└──────────────┬───────────────┘
               │ (optional) ┌──────────────────────────────┐
               ├──────────▶ │ 2. LLM Interpreter (BYO key)  │  JSON-mode extraction + merge
               │            └──────────────┬───────────────┘
               ▼                           ▼
┌──────────────────────────────┐   ┌──────────────────────────────┐
│ 3. TrackClassifier (TF-IDF   │   │ 4. DuplicateGuard             │
│    char 2-gram + kNN)        │   │    Jaccard bigram + containment│
└──────────────┬───────────────┘   └──────────────┬───────────────┘
               ▼                                  ▼
┌───────────────────────────────────────────────────────────────┐
│ 5. EligibilityJudge — profile-driven rules + fit score        │
└───────────────────────────────┬───────────────────────────────┘
                                ▼
┌───────────────────────────────────────────────────────────────┐
│ 6. ChecklistPlanner — checklist + .ics (D-1, -2h alarms)      │
└───────────────────────────────────────────────────────────────┘
```

- **No build step, no server, no database.** Pure ES modules loaded by `index.html`.
- **State/memory:** the profile, analysis history, radar marks live in `localStorage`; the optional LLM key lives only in `sessionStorage` (cleared when the tab closes) and is sent straight from the browser to the provider.
- **Guardrails:** unknown values are never treated as pass — the judge returns `확인 필요` instead of guessing; LLM failures never erase rule results; the verdict always lists the evidence used.
- **Tests:** 63 headless engine assertions + a UI smoke test (56 radar rows, analyze flow).

More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 4. Why it uses AI (and what kind)

| Component | AI/ML technique | Notes |
|---|---|---|
| Extractor | Korean rule-based NLP (pattern grammar, lexicon, context scoring, date resolution) | deterministic, auditable, runs offline |
| LLM Interpreter | LLM JSON extraction (OpenAI-compatible / Gemini) | optional, BYO key; merges over rule output; errors fall back |
| TrackClassifier | TF-IDF character n-grams + weighted kNN (supervised on 56 labelled examples) | trained at load time in the browser |
| DuplicateGuard | Similarity model (Jaccard bigram similarity) | not ML, part of the agent decision layer |

The design choice: **a useful agent should still work when the API key is missing** — and it should always show its evidence.

## 5. Try it

- Live: https://gamjja123.github.io/contest-lens/
- Local:
  ```bash
  python3 -m http.server 8080
  # open http://localhost:8080
  ```
- Run the tests (Playwright + Chromium):
  ```bash
  python3 tests/run_tests.py
  ```

### Using the LLM mode
Open **구조 · 설정 → LLM 판독 설정**, pick Gemini or an OpenAI-compatible endpoint, paste your key (stored in `sessionStorage` only), save, then toggle **LLM 판독** on the analyze tab.

## 6. Data

`data/radar.json` contains **public contest information only** — title, organizer, track, prize, fee, deadline, deliverable summary, URL — for 56 contests/hackathons. No personal data, no notes, no credentials. It powers the radar tab, the classifier, and duplicate checks.

## 7. Limitations & next steps

- Image-only notice posters need OCR/vision (not included).
- Rule extraction is tuned for Korean and KRW; English notices work only partially without the LLM mode.
- Similarity-based duplicate detection can miss reworded titles — fuzzy host matching helps.
- Next: browser-extension capture of the current page, multi-notice batch analysis, deadline sync to Google Calendar, and shared team profiles.

## 8. AI disclosure

Built during the Hackathon submission window with AI coding assistance (code review/drafting by an AI assistant) and the project itself uses AI/ML as described above. Third-party libraries: none at runtime (vanilla JS ES modules); the Pretendard font is loaded from jsDelivr CDN (optional, has local fallbacks); Playwright is used only for tests.

## License

MIT — see [`LICENSE`](LICENSE).
