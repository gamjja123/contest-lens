// ContestLens orchestrator — a small multi-agent pipeline that runs in the browser.
// Agents: Extractor → (optional LLM Interpreter) → TrackClassifier → DuplicateGuard → EligibilityJudge → ChecklistPlanner.

import { extractNotice } from './extractor.js';
import { judgeEligibility, DEFAULT_PROFILE } from './judge.js';
import { TrackClassifier } from './classifier.js';
import { duplicateCheck } from './duplicate.js';
import { buildChecklist, buildICS } from './planner.js';
import { llmExtract, mergeLLM } from './llm.js';
import { parseISO, ddayFrom } from './text.js';

export const PIPELINE_VERSION = '1.0.0';

function scorePriority(fields, judgment, classification, profile, now) {
  let score = 50;
  const notes = [];
  if (judgment.verdict === 'blocked') return { score: 0, label: '제외', notes: ['판정: 제외 권장'] };
  if (classification && (profile.preferredTracks || []).includes(classification.label)) {
    score += 15;
    notes.push(`선호 트랙(${classification.label}) 일치 +15`);
  }
  const amount = fields.prize?.amountKRW || 0;
  if (amount > 0) {
    const bonus = Math.min(20, Math.round(Math.log10(amount + 1) * 3));
    score += bonus;
    notes.push(`상금 규모 가점 +${bonus}`);
  }
  const dd = fields.deadline?.value ? ddayFrom(fields.deadline.value, now) : null;
  if (dd != null && dd >= 0) {
    if (dd <= 3) { score += 10; notes.push(`마감 임박 D-${dd} +10`); }
    else if (dd <= 7) { score += 5; notes.push(`마감 D-${dd} +5`); }
  }
  if (judgment.verdict === 'check') { score -= 10; notes.push('확인 항목 있음 -10'); }
  score = Math.max(0, Math.min(100, score));
  const label = score >= 75 ? '최우선' : score >= 55 ? '추천' : '후순위';
  return { score, label, notes };
}

export class ContestLensPipeline {
  constructor(dataset, profile) {
    this.dataset = dataset || [];
    this.profile = profile || DEFAULT_PROFILE;
    this.classifier = new TrackClassifier(this.dataset);
  }

  async analyze(rawText, opts = {}) {
    const now = opts.now || new Date();
    const trace = [];
    const step = async (agent, fn) => {
      const t = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      try {
        const out = await fn();
        trace.push({ agent, status: 'ok', ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t), summary: out.summary });
        return out.value;
      } catch (e) {
        trace.push({ agent, status: 'error', ms: 0, summary: e.message });
        return { error: e.message };
      }
    };

    const rule = await step('Extractor 에이전트', async () => {
      const r = extractNotice(rawText, { now });
      if (r.empty) throw new Error('공고문이 비어 있습니다.');
      return { summary: `필드 ${Object.keys(r.fields).length}개 추출 · 마감 ${r.fields.deadline.text} · 참가비 ${r.fields.fee.label}`, value: r };
    });
    if (rule.error) throw new Error(rule.error);

    let merged = rule;
    let llmError = null;
    if (opts.llmConfig && opts.llmConfig.provider && opts.llmConfig.apiKey) {
      const llmRes = await step('LLM Interpreter 에이전트', async () => {
        try {
          const llm = await llmExtract(rawText, opts.llmConfig);
          merged = mergeLLM(rule, llm);
          return { summary: `LLM 판독 성공 (${opts.llmConfig.provider}${opts.llmConfig.model ? ' · ' + opts.llmConfig.model : ''})`, value: llm };
        } catch (e) {
          llmError = e.message;
          throw e;
        }
      });
      if (llmRes && llmRes.error) llmError = llmRes.error;
    } else {
      trace.push({ agent: 'LLM Interpreter 에이전트', status: 'skipped', ms: 0, summary: 'API 키 없음 → 내장 규칙 엔진으로 판독' });
    }

    const fields = merged.fields;

    const classInput = fields.title && fields.title.confidence >= 0.5 ? fields.title.value : String(rawText).slice(0, 300);
    const classification = await step('TrackClassifier (TF-IDF kNN)', async () => {
      const c = this.classifier.classify(classInput);
      return { summary: `트랙 예측: ${c.label} (${Math.round(c.confidence * 100)}%)`, value: c };
    });

    const dupTitle = fields.title?.value || '';
    const dupHost = fields.host?.value === '미확인' ? '' : fields.host?.value;
    const dup = await step('DuplicateGuard 에이전트', async () => {
      const d = duplicateCheck({ title: dupTitle, host: dupHost }, this.dataset);
      return { summary: d.label, value: d };
    });

    const judgment = await step('EligibilityJudge 에이전트', async () => {
      const j = judgeEligibility(fields, this.profile, now);
      return { summary: `${j.label} (점수 ${j.score})`, value: j };
    });

    const checklist = await step('ChecklistPlanner 에이전트', async () => {
      const ck = buildChecklist(fields, judgment);
      return { summary: `체크리스트 ${ck.total}개 항목`, value: ck };
    });

    const deadlineIso = fields.deadline?.value ? `${fields.deadline.value} ${fields.deadline.time || '23:59'}` : null;
    const ics = buildICS({
      title: fields.title?.value,
      deadline: deadlineIso,
      url: '',
      description: `${fields.host?.value || ''} · 판정: ${judgment.label}`,
    });

    const priority = scorePriority(fields, judgment, classification, this.profile, now);
    const parsed = parseISO(deadlineIso);

    return {
      version: PIPELINE_VERSION,
      generatedAt: new Date().toISOString(),
      engine: merged.llmUsed ? `LLM(${opts.llmConfig.provider}) + 규칙 엔진` : '내장 규칙 엔진 (키 불필요)',
      llmError,
      fields,
      judgment,
      classification,
      duplicate: dup,
      checklist,
      ics,
      priority,
      deadlineISO: parsed ? parsed.toISOString() : null,
      trace,
      raw: String(rawText).slice(0, 4000),
    };
  }
}
