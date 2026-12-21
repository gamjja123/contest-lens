// Extractor agent — rule-based Korean notice reader.
// Returns each field with a confidence score and the evidence span it was read from.

import { norm, lines, snippet } from './text.js';

const DATE_KW = ['마감', '까지', '제출', '접수', '종료', '기간'];
const PRIZE_KW = ['상금', '시상', '대상', '최우수', '우수', '장려', '1등', '2등', '3등', '총상금', '총 상금'];

function findDateCandidates(text, today) {
  const out = [];
  const push = (y, mo, d, index, len) => {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return;
    const date = new Date(y, mo - 1, d);
    if (isNaN(date.getTime())) return;
    const ctx = text.slice(Math.max(0, index - 32), Math.min(text.length, index + len + 32));
    let score = 0;
    if (/마감|까지|제출|종료/.test(ctx)) score += 3;
    if (/접수|기간|공모|~/.test(ctx)) score += 2;
    if (/생년|출생|201\d|202[0-3]/.test(ctx)) score -= 2;
    out.push({ y, mo, d, index, len, score, ctx });
  };

  let m;
  const reFull = /(\d{4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
  while ((m = reFull.exec(text))) {
    push(Number(m[1]), Number(m[2]), Number(m[3]), m.index, m[0].length);
  }
  const reMD = /(?<![\d.])(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
  while ((m = reMD.exec(text))) {
    let y = today.getFullYear();
    const candidate = new Date(y, Number(m[1]) - 1, Number(m[2]));
    if (candidate.getTime() < today.getTime() - 86400000 * 2) y += 1;
    push(y, Number(m[1]), Number(m[2]), m.index, m[0].length);
  }
  const reShort = /(?<![\d.\/])(\d{1,2})\s*[.\/]\s*(\d{1,2})(?![\d.\/])/g;
  while ((m = reShort.exec(text))) {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    let y = today.getFullYear();
    const candidate = new Date(y, mo - 1, d);
    if (candidate.getTime() < today.getTime() - 86400000 * 2) y += 1;
    push(y, mo, d, m.index, m[0].length);
  }
  return out;
}

function pickTime(text, index, len) {
  const near = text.slice(Math.max(0, index - 18), Math.min(text.length, index + len + 26));
  let m = near.match(/(\d{1,2}):(\d{2})/);
  if (m) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh <= 24 && mm < 60) return hh === 24 ? '23:59' : `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  m = near.match(/(\d{1,2})\s?시\s?(\d{2})?\s?분?/);
  if (m) {
    const hh = Number(m[1]);
    if (hh <= 24) return `${String(hh === 24 ? 23 : hh).padStart(2, '0')}:${m[2] ? m[2] : hh === 24 ? '59' : '00'}`;
  }
  if (/자정/.test(near)) return '24:00';
  return '23:59';
}

function extractDeadline(text, today) {
  const cands = findDateCandidates(text, today);
  if (!cands.length) {
    return { value: null, text: '미확인', confidence: 0.1, evidence: '날짜 형식을 찾지 못했습니다.' };
  }
  cands.sort((a, b) => b.score - a.score || new Date(b.y, b.mo - 1, b.d) - new Date(a.y, a.mo - 1, a.d));
  const best = cands[0];
  const time = pickTime(text, best.index, best.len);
  const iso = `${best.y}-${String(best.mo).padStart(2, '0')}-${String(best.d).padStart(2, '0')}`;
  const confidence = Math.min(0.96, 0.55 + best.score * 0.1);
  return {
    value: iso,
    time,
    text: `${iso} ${time}`,
    confidence,
    evidence: snippet(text, best.index, best.len),
    candidates: cands.length,
  };
}

function extractFee(text) {
  const patterns = [
    { re: /(?:참가비|참가\s*비용|출품비|출품료|응모비|응모\s*료)\s*[:：]?\s*(무료|없음|면제|0\s*원)/, fee: 0, conf: 0.95 },
    { re: /(?:참가비|참가\s*비용|출품비|출품료|응모비)[^.\n]{0,14}(?:무료|없음|면제)/, fee: 0, conf: 0.9 },
    { re: /(?:참가비|출품비|출품료|응모비|참가\s*비용)\s*[:：]?\s*([0-9][0-9,]{2,})\s*원/, fee: null, conf: 0.92 },
    { re: /(?:참가비|출품비|출품료|응모비|참가\s*비용)\s*[:：]?\s*([0-9.]+)\s*만\s*원/, fee: null, conf: 0.92 },
    { re: /무료\s*(?:참가|접수|응모|출품|공모|신청)|(?:참가|접수|응모|출품)\s*무료|비용\s*없음/, fee: 0, conf: 0.7 },
  ];
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    let fee = p.fee;
    if (fee === null) {
      const raw = m[1].replace(/,/g, '');
      fee = m[0].includes('만') ? Math.round(Number(raw) * 10000) : Math.round(Number(raw));
    }
    return { value: fee, label: fee === 0 ? '무료' : `${fee.toLocaleString('ko-KR')}원`, confidence: p.conf, evidence: snippet(text, m.index, m[0].length) };
  }
  return { value: null, label: '미확인', confidence: 0.2, evidence: '참가비 문구를 찾지 못했습니다.' };
}

function parseWon(numStr, unit) {
  const n = Number(String(numStr).replace(/,/g, ''));
  if (isNaN(n)) return null;
  if (unit.includes('억')) return Math.round(n * 1e8);
  if (unit.includes('천만')) return Math.round(n * 1e7);
  if (unit.includes('만')) return Math.round(n * 1e4);
  return Math.round(n);
}

function extractPrize(text) {
  const found = [];
  const re = /([0-9][0-9,.]*)\s*(억\s?원|천만\s?원|만\s?원|원)/g;
  let m;
  while ((m = re.exec(text))) {
    const ctx = text.slice(Math.max(0, m.index - 36), Math.min(text.length, m.index + m[0].length + 12));
    if (!PRIZE_KW.some((k) => ctx.includes(k))) continue;
    const amount = parseWon(m[1], m[2]);
    if (amount != null) found.push({ amount, index: m.index, len: m[0].length });
  }
  const usd = text.match(/\$\s?([0-9][0-9,]{2,})/);
  const sentences = text
    .split(/\n|(?<=[.·])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 4 && s.length < 220 && (s.includes('상금') || s.includes('시상') || /대상|최우수|우수|장려/.test(s)));
  const prizeText = sentences.slice(0, 3).join(' / ').slice(0, 260);
  if (!found.length && !usd) {
    return { amountKRW: null, usd: null, text: prizeText || '미확인', confidence: prizeText ? 0.5 : 0.2, evidence: prizeText || '상금 문구를 찾지 못했습니다.' };
  }
  found.sort((a, b) => b.amount - a.amount);
  const top = found[0];
  return {
    amountKRW: top ? top.amount : null,
    usd: usd ? Number(usd[1].replace(/,/g, '')) : null,
    text: prizeText || (top ? snippet(text, top.index, top.len) : `$${usd[1]}`),
    confidence: top ? 0.85 : 0.6,
    evidence: top ? snippet(text, top.index, top.len) : (usd ? snippet(text, usd.index, usd[0].length) : ''),
  };
}

function extractEligibility(text) {
  const out = {
    studentOnly: null,
    studentAllowed: null,
    minAge: null,
    teamRequired: null,
    teamAllowed: null,
    regionLimited: null,
    openToAll: null,
    evidence: [],
  };
  const addEv = (s) => { if (s && !out.evidence.includes(s)) out.evidence.push(s); };

  const studentKw = /(대학\s*\(원\)\s*생|대학생|대학원생|재학생|휴학생|고등학생|중학생|초등학생|학생\s*만|학생\s*대상)/;
  const everyoneKw = /(누구나|전\s?국민|대한민국\s?국민|국내외\s?누구나|일반인|제한\s?없음|연령\s?제한\s?없음)/;
  let m = text.match(studentKw);
  if (m) {
    addEv(snippet(text, m.index, m[0].length));
    const onlyCtx = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
    out.studentOnly = /만|only|한정|재학\s?중|재학생\s*대상|학생\s*만|대상\s*[:：]?\s*(대학생|대학|고등|중)/.test(onlyCtx) && !everyoneKw.test(text) ? true : (everyoneKw.test(text) ? false : null);
    if (/학생\s*만|대학\s*\(원\)\s*생\s*만|대학생\s*만/.test(text)) out.studentOnly = true;
  }
  m = text.match(everyoneKw);
  if (m) {
    out.studentAllowed = true;
    out.openToAll = true;
    addEv(snippet(text, m.index, m[0].length));
  }
  m = text.match(/만\s?(\d{1,2})\s?세\s?이상/);
  if (m) {
    out.minAge = Number(m[1]);
    addEv(snippet(text, m.index, m[0].length));
  }
  if (/(개인\s*(또는|\/|·|,|\s)?\s*팀|개인\s*및\s*팀|개인\s*참가\s*가능|1인\s*참가|혼자|개인\s*또는\s*최대)/.test(text)) {
    out.teamAllowed = true;
    out.teamRequired = false;
  }
  m = text.match(/(팀\s*필수|팀으로만|반드시\s*팀|팀\s*단위\s*(참가|신청)|[2-5]인\s?이상\s*(팀|참가)|팀을?\s*구성해\s*참가|개인\s*참가\s*불가|개인\s*참가\s*는?\s*불가)/);
  if (m) {
    out.teamRequired = true;
    addEv(snippet(text, m.index, m[0].length));
  }
  m = text.match(/(지역\s?제한|거주\s?지|도민만|시민만|구민만|군민만|관내|해당\s?지역|재학\s?중인\s?학생|소속\s?대학|전남대|부산\s?지역|서울\s?거주)/);
  if (m && !/지역\s?제한\s?없음|전\s?국민|전국\s?누구나/.test(text)) {
    out.regionLimited = true;
    addEv(snippet(text, m.index, m[0].length));
  } else if (m) {
    out.regionLimited = false;
  }
  return out;
}

function extractDeliverables(text) {
  const channels = [];
  if (/이메일|e-mail|email|메일\s*(접수|제출|발송)/i.test(text)) channels.push('이메일');
  if (/구글\s?폼|google\s*form|forms\.gle|docs\.google\.com\/forms/i.test(text)) channels.push('구글폼');
  if (/네이버\s?폼|form\.naver\.com|naver\.me/i.test(text)) channels.push('네이버폼');
  if (/홈페이지|사이트|공식\s?페이지|온라인\s?접수|링크\s?제출|구글\s?드라이브|드라이브\s?링크/i.test(text)) channels.push('홈페이지/링크');
  if (/방문\s*(접수|제출)|현장\s*(접수|제출)|우편/.test(text)) channels.push('방문/우편');

  const docRules = [
    ['참가신청서', /참가\s?신청서|신청서\s*(작성|제출|양식)/],
    ['개인정보 동의서', /개인정보\s*(수집|처리|이용)?\s*동의/],
    ['작품설명서', /작품\s?설명서|작품\s?소개서|작품\s?개요|작품설명/],
    ['제안서/기획서', /제안서|기획서|사업계획서|아이디어\s?제안/],
    ['AI 활용 내역', /AI\s?활용\s*(증빙|내역|여부|설명)|인공지능\s?활용/],
    ['자필 서명', /자필|서명|날인|인감/],
    ['재학·경력 증명', /재학\s?증명|경력\s?증명|증빙\s?서류/],
    ['저작권·활용 동의', /저작권|활용\s?동의|홍보\s?동의/],
  ];
  const docs = docRules.filter(([, re]) => re.test(text)).map(([name]) => name);

  const media = [];
  if (/영상|동영상|mp4|숏폼|릴스|유튜브|shorts/i.test(text)) media.push('영상');
  if (/포스터|이미지|jpg|png|사진|웹툰|4컷/i.test(text)) media.push('이미지');
  if (/음원|음악|mp3|wav|작곡|노래|가사/i.test(text)) media.push('음악');
  if (/pdf|hwp|hwpx|ppt|pptx|docx|문서/i.test(text)) media.push('문서');

  const constraints = [];
  const addC = (re, label) => { const m = text.match(re); if (m) constraints.push(`${label}: ${m[0].trim()}`); };
  addC(/\d{3,4}\s?[×xX]\s?\d{3,4}/, '해상도');
  addC(/[0-9]+\s?(?:초|[0-9]+\s?분)(?:\s?이내|\s?이상|\s?내외)?/, '길이');
  addC(/[0-9]+\s?(?:MB|GB)\s?이하/i, '용량');
  addC(/A4\s?[0-9]+\s?(?:장|쪽|매|p)|[0-9]+\s?(?:장|매|쪽)\s?이내/, '분량');
  addC(/[0-9,]+\s?자\s?이내|[0-9,]+\s?자\s?이상/, '글자수');
  addC(/1인\s?[0-9]+?\s?(?:건|작품|곡|점|편)|최대\s?[0-9]+?\s?(?:건|작품|곡|점)/, '출품 수');

  const signature = /자필|서명|날인|인감/.test(text);
  return { channels, docs, media, constraints, signature };
}

function extractOffline(text) {
  const evidences = [];
  const requiredRes = [
    /(오프라인|대면|현장|집체)\s*(참석|발표|심사|시상|교육|행사|설명회)?[^.\n]{0,24}(필수|의무|반드시|참여)/g,
    /(참석|발표|시상식|시상)\s*(참석|발표|평가)?[^.\n]{0,16}(필수|의무|반드시|참여\s?의무)/g,
    /(집체\s?교육|대면\s?발표|대면\s?심사|오프라인\s?발표|오프라인\s?심사|현장\s?심사|방문\s?접수)/g,
    /(시상식|시상|발표회|상영회)[^\n]{0,40}(참석|참여)/g,
    /참석\s?필수|필수\s?참석|참석\s?의무/g,
  ];
  for (const re of requiredRes) {
    let m;
    while ((m = re.exec(text))) {
      const ctx = snippet(text, m.index, m[0].length);
      if (!/온라인\s?(심사|시상|발표)|비대면|참석\s?필수\s?없|오프라인\s?(참석\s?)?없|필수\s?아님|불필요/.test(ctx)) evidences.push(ctx);
    }
  }
  const negated = /(온라인\s?(심사|시상|발표)|비대면\s?(심사|시상)|오프라인\s?(참석\s?)?(없음|없습니다|없이)|참석\s?필수\s?아님|필수\s?참석\s?아님|온라인으로\s?진행)/.test(text);
  const required = evidences.length > 0 && !(negated && evidences.length === 0);
  return {
    required: evidences.length ? (negated && !evidences.length ? false : true) : (negated ? false : null),
    evidences: [...new Set(evidences)].slice(0, 3),
    negated,
  };
}

function extractTitle(text) {
  const ls = lines(text);
  for (const l of ls.slice(0, 8)) {
    if (l.length >= 4 && l.length <= 90 && /공모전|공모|해커톤|경진대회|챌린지|이벤트|대회|장학/.test(l) && !/^(■|●|○|\*|-)/.test(l)) {
      return { value: l.replace(/^[\[\]()\s]+|[\[\]()\s]+$/g, '').slice(0, 90), confidence: 0.8, evidence: l.slice(0, 100) };
    }
  }
  return { value: (ls[0] || '제목 미확인').slice(0, 90), confidence: 0.35, evidence: (ls[0] || '').slice(0, 100) };
}

function extractHost(text) {
  const m = text.match(/(?:주최|주관|운영|主办|주최·주관|주최\s*및\s*주관)\s*[:：]?\s*([^\n]{2,60})/);
  if (m) return { value: m[1].trim().replace(/\s{2,}/g, ' ').slice(0, 60), confidence: 0.82, evidence: m[0].slice(0, 90) };
  return { value: '미확인', confidence: 0.2, evidence: '주최/주관 문구를 찾지 못했습니다.' };
}

export function extractNotice(raw, opts = {}) {
  const text = norm(raw);
  const today = opts.now || new Date();
  if (!text) {
    return { empty: true, fields: {} };
  }
  const deadline = extractDeadline(text, today);
  const fee = extractFee(text);
  const prize = extractPrize(text);
  const eligibility = extractEligibility(text);
  const deliverables = extractDeliverables(text);
  const offline = extractOffline(text);
  const title = extractTitle(text);
  const host = extractHost(text);

  return {
    empty: false,
    fields: { title, host, deadline, fee, prize, eligibility, deliverables, offline },
    meta: { chars: text.length, extractedAt: new Date().toISOString() },
  };
}
