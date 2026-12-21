// Optional LLM adapter — bring-your-own key.
// Works with any OpenAI-compatible chat completions endpoint, or Google Gemini.
// The key stays in this browser tab (sessionStorage only) and is sent directly to the provider.

const SCHEMA_HINT = `{
  "title": "공모전 이름",
  "host": "주최/주관 기관",
  "deadline": "YYYY-MM-DD HH:MM 또는 null",
  "feeKRW": 0 또는 숫자 또는 null,
  "prizeText": "상금 요약",
  "eligibility": {"studentOnly": true/false/null, "minAge": 숫자 또는 null, "teamRequired": true/false/null, "regionLimited": true/false/null, "openToAll": true/false/null},
  "deliverables": {"channels": ["이메일","구글폼","네이버폼","홈페이지/링크","방문/우편"], "docs": ["참가신청서","개인정보 동의서","작품설명서","제안서/기획서","AI 활용 내역","자필 서명","재학·경력 증명","저작권·활용 동의"], "media": ["영상","이미지","음악","문서"], "signature": true/false},
  "offlineRequired": true/false/null,
  "notes": "심사 기준·주의사항 한 줄 요약"
}`;

const PROMPT = `너는 한국 공모전 공고문을 판독하는 추출기다. 아래 공고문에서 정보를 읽어 JSON 객체 하나만 출력하라. 설명 문장이나 마크다운 코드블록을 붙이지 마라.
규칙:
- 문서에 없는 내용은 null로 둔다. 추측하지 않는다.
- 오프라인 시상식·대면 발표·집체 교육 참석이 필수면 offlineRequired=true, 온라인 진행이면 false.
- 참가비가 명시적으로 무료/없음이면 feeKRW=0.
- 날짜는 한국 시간 기준 YYYY-MM-DD HH:MM 형식으로 정규화한다.
- 출력 스키마:
${SCHEMA_HINT}

[공고문]
`;

function safeJson(text) {
  if (!text) return null;
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  try { return JSON.parse(t); } catch { return null; }
}

export async function llmExtract(noticeText, cfg) {
  if (!cfg || !cfg.apiKey || !cfg.provider) throw new Error('LLM 설정이 없습니다.');
  const prompt = PROMPT + String(noticeText).slice(0, 6000);
  let raw = '';

  if (cfg.provider === 'gemini') {
    const model = cfg.model || 'gemini-2.0-flash';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 1200 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini API 오류 ${res.status}`);
    const data = await res.json();
    raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  } else {
    const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const model = cfg.model || 'gpt-4o-mini';
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: '너는 한국 공모전 공고문에서 구조화된 JSON만 추출한다.' },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`LLM API 오류 ${res.status}`);
    const data = await res.json();
    raw = data?.choices?.[0]?.message?.content || '';
  }
  const parsed = safeJson(raw);
  if (!parsed) throw new Error('LLM 응답을 JSON으로 해석하지 못했습니다.');
  return parsed;
}

export function mergeLLM(ruleResult, llm) {
  if (!llm) return ruleResult;
  const f = ruleResult.fields;
  const merged = JSON.parse(JSON.stringify(f));

  if (llm.title && (!f.title || f.title.confidence < 0.8)) merged.title = { value: llm.title, confidence: 0.9, evidence: 'LLM 판독' };
  else if (llm.title && f.title) merged.title = { ...f.title, value: llm.title, confidence: Math.max(f.title.confidence, 0.9), evidence: `${f.title.evidence} · LLM 일치` };
  if (llm.host && llm.host !== '미확인') merged.host = { value: llm.host, confidence: 0.9, evidence: 'LLM 판독' };

  if (llm.deadline) {
    const m = String(llm.deadline).match(/(\d{4}-\d{1,2}-\d{1,2})(?:\s+(\d{1,2}:\d{2}))?/);
    if (m) {
      const iso = m[1].split('-').map((x, i) => (i === 0 ? x : x.padStart(2, '0'))).join('-');
      const time = m[2] || (f.deadline && f.deadline.time) || '23:59';
      merged.deadline = { value: iso, time, text: `${iso} ${time}`, confidence: Math.max(f.deadline?.confidence || 0, 0.9), evidence: `${f.deadline?.evidence || ''} · LLM 판독`.trim() };
    }
  }
  if (llm.feeKRW != null && llm.feeKRW !== '') {
    const fee = Number(llm.feeKRW);
    if (!isNaN(fee)) merged.fee = { value: fee, label: fee === 0 ? '무료' : `${fee.toLocaleString('ko-KR')}원`, confidence: 0.9, evidence: `${f.fee?.evidence || ''} · LLM 판독`.trim() };
  }
  if (llm.prizeText) merged.prize = { ...(f.prize || {}), text: String(llm.prizeText).slice(0, 260), confidence: Math.max(f.prize?.confidence || 0, 0.85) };
  if (llm.eligibility) {
    merged.eligibility = { ...f.eligibility, ...Object.fromEntries(Object.entries(llm.eligibility).filter(([, v]) => v !== null && v !== undefined)) };
  }
  if (llm.deliverables) {
    const d = llm.deliverables;
    merged.deliverables = {
      channels: Array.isArray(d.channels) && d.channels.length ? d.channels : f.deliverables.channels,
      docs: Array.isArray(d.docs) && d.docs.length ? d.docs : f.deliverables.docs,
      media: Array.isArray(d.media) && d.media.length ? d.media : f.deliverables.media,
      constraints: f.deliverables.constraints,
      signature: d.signature == null ? f.deliverables.signature : !!d.signature,
    };
  }
  if (llm.offlineRequired === true) merged.offline = { required: true, evidences: ['LLM 판독: 오프라인 참석 필수'], negated: false };
  else if (llm.offlineRequired === false) merged.offline = { required: false, evidences: ['LLM 판독: 온라인 진행'], negated: true };

  return { ...ruleResult, fields: merged, llmNotes: llm.notes || '', llmUsed: true };
}
