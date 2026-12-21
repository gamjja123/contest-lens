import { SAMPLES } from './data/samples.js';
import { ContestLensPipeline } from './engine/pipeline.js';
import { DEFAULT_PROFILE } from './engine/judge.js';
import { normalizeTrack } from './engine/classifier.js';
import { ddayFrom, escapeHtml, parseISO, formatWon } from './engine/text.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const LS = {
  profile: 'contestlens.profile.v1',
  history: 'contestlens.history.v1',
  marks: 'contestlens.marks.v1',
};
const SS = { llm: 'contestlens.llm.v1', llmOn: 'contestlens.llm.on.v1' };

let dataset = [];
let pipeline = null;
let profile = loadProfile();
let llmConfig = loadLLM();
let llmEnabled = sessionStorage.getItem(SS.llmOn) === '1';
let currentResult = null;
let history = loadJSON(LS.history, []);
let marks = loadJSON(LS.marks, {});

function loadJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function loadProfile() {
  const p = loadJSON(LS.profile, null);
  return p && typeof p === 'object' ? { ...DEFAULT_PROFILE, ...p } : { ...DEFAULT_PROFILE };
}
function loadLLM() {
  try { return JSON.parse(sessionStorage.getItem(SS.llm)) || { provider: 'none', apiKey: '', model: '', baseUrl: '' }; }
  catch { return { provider: 'none', apiKey: '', model: '', baseUrl: '' }; }
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------------- Init ---------------- */
async function init() {
  try {
    dataset = await (await fetch('data/radar.json')).json();
  } catch (e) {
    dataset = [];
  }
  pipeline = new ContestLensPipeline(dataset, profile);
  $('#datasetMeta').textContent = `공개 공모전 데이터셋 ${dataset.length}건`;
  $('#radarCountBadge').textContent = dataset.length;
  const h1 = $('#tab-radar h1');
  if (h1) h1.textContent = `내 레이더 — 관리 중인 공모전 ${dataset.length}`;

  // samples
  const sel = $('#sampleSelect');
  sel.innerHTML = '<option value="">— 예시를 고르면 아래에 채워집니다 —</option>' + SAMPLES.map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join('');
  sel.addEventListener('change', () => {
    const s = SAMPLES.find((x) => x.id === sel.value);
    if (s) $('#noticeInput').value = s.text;
  });

  // tabs
  $$('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  $('#profileChip').addEventListener('click', () => switchTab('about'));

  // analyze
  $('#analyzeBtn').addEventListener('click', runAnalyze);
  $('#clearBtn').addEventListener('click', () => { $('#noticeInput').value = ''; $('#sampleSelect').value = ''; $('#resultPane').innerHTML = '<div class="empty-state"><div class="big">◎</div><div>공고문을 붙여넣고 <b>요강 판독하기</b>를 누르면 결과가 여기에 나타납니다.</div></div>'; currentResult = null; });
  $('#llmToggle').checked = llmEnabled;
  $('#llmToggle').addEventListener('change', (e) => {
    if (e.target.checked && !(llmConfig.apiKey && llmConfig.provider !== 'none')) {
      e.target.checked = false;
      toast('구조·설정 탭에서 LLM 제공자와 API 키를 먼저 입력하세요');
      return;
    }
    llmEnabled = e.target.checked;
    sessionStorage.setItem(SS.llmOn, llmEnabled ? '1' : '0');
    renderLLMState();
  });

  // radar controls
  $('#radarSearch').addEventListener('input', renderRadar);
  $('#radarTrack').addEventListener('change', renderRadar);
  $('#radarSort').addEventListener('change', renderRadar);
  $('#radarOpenOnly').addEventListener('change', renderRadar);

  // profile form
  fillProfileForm();
  $('#pSave').addEventListener('click', saveProfileForm);
  $('#pReset').addEventListener('click', () => { profile = { ...DEFAULT_PROFILE }; localStorage.setItem(LS.profile, JSON.stringify(profile)); pipeline.profile = profile; fillProfileForm(); renderProfileChip(); toast('기본 프로필로 되돌렸습니다'); });

  // llm form
  fillLLMForm();
  $('#llmSave').addEventListener('click', saveLLMForm);
  $('#llmClear').addEventListener('click', () => { llmConfig = { provider: 'none', apiKey: '', model: '', baseUrl: '' }; llmEnabled = false; sessionStorage.removeItem(SS.llm); sessionStorage.removeItem(SS.llmOn); fillLLMForm(); renderLLMState(); $('#llmToggle').checked = false; toast('LLM 키를 지웠습니다'); });

  // track options
  const tracks = [...new Set(dataset.map((d) => normalizeTrack(d.track)))];
  $('#radarTrack').innerHTML = '<option value="">전체 트랙</option>' + tracks.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');

  renderProfileChip();
  renderLLMState();
  renderRadar();
  renderHistory();
  bindResultActions();
}

function switchTab(name) {
  $$('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
  if (name === 'about') fillProfileForm();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------- Profile ---------------- */
function renderProfileChip() {
  const parts = [profile.job, profile.student ? '재학생' : '학생 아님', profile.individualOnly ? '개인' : '개인·팀', profile.maxFee > 0 ? `참가비 ${formatWon(profile.maxFee)}까지` : '무료만', profile.allowOffline ? '오프라인 허용' : '오프라인 불가'];
  $('#profileChipText').textContent = parts.filter(Boolean).join(' · ');
}
function fillProfileForm() {
  $('#pJob').value = profile.job || '';
  $('#pEdu').value = profile.education || '';
  $('#pAge').value = profile.age ?? '';
  $('#pRegion').value = profile.region || '';
  $('#pMaxFee').value = profile.maxFee ?? 0;
  $('#pTracks').value = (profile.preferredTracks || []).join(', ');
  $('#pStudent').checked = !!profile.student;
  $('#pIndividual').checked = !!profile.individualOnly;
  $('#pOffline').checked = !!profile.allowOffline;
}
function saveProfileForm() {
  profile = {
    ...profile,
    job: $('#pJob').value.trim(),
    education: $('#pEdu').value.trim(),
    age: Number($('#pAge').value) || null,
    region: $('#pRegion').value.trim(),
    maxFee: Math.max(0, Number($('#pMaxFee').value) || 0),
    preferredTracks: $('#pTracks').value.split(',').map((s) => s.trim()).filter(Boolean),
    student: $('#pStudent').checked,
    individualOnly: $('#pIndividual').checked,
    allowOffline: $('#pOffline').checked,
  };
  localStorage.setItem(LS.profile, JSON.stringify(profile));
  pipeline.profile = profile;
  renderProfileChip();
  toast('프로필을 저장했습니다. 다음 판독부터 적용됩니다.');
}

/* ---------------- LLM settings ---------------- */
function renderLLMState() {
  const on = llmEnabled && llmConfig.apiKey && llmConfig.provider !== 'none';
  $('#llmState').textContent = on ? `(켜짐 · ${llmConfig.provider}${llmConfig.model ? ' / ' + llmConfig.model : ''})` : '(키 없음 → 규칙 엔진)';
  const status = $('#llmStatus');
  if (status) status.textContent = llmConfig.apiKey ? `설정됨: ${llmConfig.provider}${llmConfig.model ? ' · ' + llmConfig.model : ''}` : '미설정';
}
function fillLLMForm() {
  $('#llmProvider').value = llmConfig.provider || 'none';
  $('#llmKey').value = llmConfig.apiKey || '';
  $('#llmModel').value = llmConfig.model || '';
  $('#llmBaseUrl').value = llmConfig.baseUrl || '';
}
function saveLLMForm() {
  const provider = $('#llmProvider').value;
  llmConfig = {
    provider,
    apiKey: $('#llmKey').value.trim(),
    model: $('#llmModel').value.trim(),
    baseUrl: $('#llmBaseUrl').value.trim(),
  };
  sessionStorage.setItem(SS.llm, JSON.stringify(llmConfig));
  if (provider === 'none' || !llmConfig.apiKey) {
    llmEnabled = false;
    sessionStorage.removeItem(SS.llmOn);
    $('#llmToggle').checked = false;
  }
  renderLLMState();
  toast(provider === 'none' || !llmConfig.apiKey ? '제공자·API 키가 없어 규칙 엔진으로 동작합니다' : 'LLM 설정을 적용했습니다');
}

/* ---------------- Analyze ---------------- */
async function runAnalyze() {
  const text = $('#noticeInput').value.trim();
  if (!text) { toast('공고문을 먼저 붙여넣어 주세요'); return; }
  const btn = $('#analyzeBtn');
  btn.disabled = true;
  btn.textContent = '판독 중…';
  try {
    const opts = {};
    if (llmEnabled && llmConfig.apiKey && llmConfig.provider !== 'none') opts.llmConfig = llmConfig;
    const result = await pipeline.analyze(text, opts);
    currentResult = result;
    renderResult(result);
    pushHistory(result, text);
    bindResultActions();
    if (result.llmError) toast('LLM 호출 실패 → 내장 규칙 엔진 결과를 사용했습니다: ' + result.llmError);
  } catch (e) {
    $('#resultPane').innerHTML = `<div class="verdict blocked"><div><div class="vlabel">판독 실패</div><div class="vsub">${escapeHtml(e.message)}</div></div></div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '요강 판독하기';
  }
}

function confPct(c) { return Math.round((c || 0) * 100); }
function confBar(c) {
  const p = confPct(c);
  return `<span class="conf">신뢰도 ${p}%</span>`;
}

function tags(arr, cls = '') {
  return (arr || []).map((x) => `<span class="tag ${cls}">${escapeHtml(x)}</span>`).join('') || '<span class="hint">없음</span>';
}

function renderResult(r) {
  const f = r.fields;
  const j = r.judgment;
  const c = r.classification;
  const d = r.duplicate;
  const el = f.eligibility || {};
  const dv = f.deliverables || {};

  const eligSummary = [];
  if (el.studentOnly === true) eligSummary.push('학생만');
  if (el.openToAll) eligSummary.push('누구나');
  if (el.minAge) eligSummary.push(`만 ${el.minAge}세 이상`);
  if (el.teamRequired) eligSummary.push('팀 필수');
  else if (el.teamAllowed) eligSummary.push('개인/팀 가능');
  if (el.regionLimited) eligSummary.push('지역·소속 제한');

  const offlineText = f.offline?.required === true ? '오프라인 참석 필수' : f.offline?.required === false ? '온라인 진행' : '미확인';

  const traceHtml = (r.trace || []).map((t) => `<span class="t ${t.status}" title="${escapeHtml(t.summary)}">${t.status === 'skipped' ? '⏭' : t.status === 'error' ? '⚠' : '✓'} ${escapeHtml(t.agent)} <small>${escapeHtml(t.summary)}</small></span>`).join('');

  const findingsHtml = j.findings.map((x) => `<li class="finding ${x.level}"><span class="dot"></span><div><b>${escapeHtml(x.title)}</b> — ${escapeHtml(x.detail)}${x.evidence ? `<span class="ev">근거: ${escapeHtml(x.evidence)}</span>` : ''}</div></li>`).join('');

  const dupMatches = (d.matches || []).filter((m) => m.score > 0.05).slice(0, 3).map((m) => `<div class="dup-row"><span>${escapeHtml(m.title)} <span class="hint">(${escapeHtml(m.host || '')})</span></span><b>${Math.round(m.score * 100)}%</b></div>`).join('');

  const checklistHtml = r.checklist.items.map((it, i) => `<li data-idx="${i}" class="${it.done ? 'done' : ''}"><input type="checkbox" ${it.done ? 'checked' : ''} aria-label="${escapeHtml(it.text)}" /><span class="cat">${escapeHtml(it.cat)}</span><span class="txt">${escapeHtml(it.text)}</span></li>`).join('');

  const engineBadge = r.engine;

  $('#resultPane').innerHTML = `
    <div class="verdict ${j.verdict}">
      <div>
        <span class="badge">${escapeHtml(j.label)}</span>
        <div class="vlabel">${escapeHtml(f.title?.value || '제목 미확인')}</div>
        <div class="vsub">우선순위 ${escapeHtml(r.priority.label)} (${r.priority.score}점) · 판독: ${escapeHtml(engineBadge)} · ${escapeHtml(f.host?.value || '')}</div>
      </div>
      <div class="score-ring"><div class="num">${j.score}</div><div class="cap">적합도</div></div>
    </div>
    <div class="trace">${traceHtml}</div>

    <h3>판정 근거</h3>
    <ul class="findings">${findingsHtml}</ul>

    <h3>추출 결과 <span class="hint">— 근거 문장과 신뢰도</span></h3>
    <dl class="kv">
      <dt>제목</dt><dd>${escapeHtml(f.title?.value || '미확인')}${confBar(f.title?.confidence)}</dd>
      <dt>주최·주관</dt><dd>${escapeHtml(f.host?.value || '미확인')}${confBar(f.host?.confidence)}</dd>
      <dt>마감</dt><dd><b>${escapeHtml(f.deadline?.text || '미확인')}</b>${confBar(f.deadline?.confidence)}${f.deadline?.evidence ? `<span class="ev">${escapeHtml(f.deadline.evidence)}</span>` : ''}</dd>
      <dt>참가비</dt><dd><b>${escapeHtml(f.fee?.label || '미확인')}</b>${confBar(f.fee?.confidence)}${f.fee?.evidence ? `<span class="ev">${escapeHtml(f.fee.evidence)}</span>` : ''}</dd>
      <dt>상금</dt><dd>${escapeHtml(f.prize?.text || '미확인')}${f.prize?.amountKRW ? ` <span class="tag green">최대 ${formatWon(f.prize.amountKRW)}</span>` : ''}${f.prize?.usd ? ` <span class="tag green">$${f.prize.usd.toLocaleString()}</span>` : ''}${f.prize?.evidence ? `<span class="ev">${escapeHtml(f.prize.evidence)}</span>` : ''}</dd>
      <dt>참가 대상</dt><dd>${eligSummary.length ? tags(eligSummary, 'accent') : '<span class="hint">미확인</span>'}</dd>
      <dt>접수 방법</dt><dd>${tags(dv.channels, 'accent')}</dd>
      <dt>제출 서류</dt><dd>${tags(dv.docs)}</dd>
      <dt>작품 형식</dt><dd>${tags(dv.media)}</dd>
      <dt>규격</dt><dd>${tags(dv.constraints)}</dd>
      <dt>오프라인</dt><dd><b>${escapeHtml(offlineText)}</b>${(f.offline?.evidences || []).length ? `<span class="ev">${escapeHtml(f.offline.evidences[0])}</span>` : ''}</dd>
    </dl>

    <h3>트랙 분류 <span class="hint">— 내장 TF-IDF kNN (${dataset.length}건 학습)</span></h3>
    <div><span class="tag accent">${escapeHtml(c.label)}</span> <span class="hint">신뢰도 ${confPct(c.confidence)}%</span></div>
    <div class="hint" style="margin-top:4px">가까운 이웃: ${(c.neighbors || []).map((n) => `「${escapeHtml(n.title)}」 ${n.score}`).join(' · ')}</div>

    <h3>중복 응모 검사</h3>
    <div><span class="tag ${d.status === 'duplicate' ? 'red' : d.status === 'similar' ? 'amber' : 'green'}">${escapeHtml(d.label)}</span></div>
    <div style="margin-top:6px">${dupMatches || '<span class="hint">유사한 기존 공고가 없습니다.</span>'}</div>

    <h3>할 일 체크리스트 <span class="hint" id="checkProgress"></span></h3>
    <ul class="checklist" id="checklist">${checklistHtml}</ul>

    <div class="row" style="margin-top:14px">
      <button class="btn primary small" id="btnICS" ${r.ics ? '' : 'disabled'}>📅 .ics 캘린더 저장</button>
      <button class="btn small" id="btnCopyJson">JSON 복사</button>
      <button class="btn ghost small" id="btnTrace">파이프라인 trace 보기</button>
    </div>
    <pre class="arch" id="tracePre" style="display:none;margin-top:10px">${escapeHtml(JSON.stringify({ engine: r.engine, trace: r.trace, priority: r.priority }, null, 2))}</pre>
  `;
  updateCheckProgress();
}

function updateCheckProgress() {
  if (!currentResult) return;
  const items = currentResult.checklist.items;
  const done = items.filter((i) => i.done).length;
  const p = $('#checkProgress');
  if (p) p.textContent = `${done}/${items.length} 완료`;
}

function bindResultActions() {
  const list = $('#checklist');
  if (list && !list.dataset.bound) {
    list.dataset.bound = '1';
    list.addEventListener('change', (e) => {
      const li = e.target.closest('li');
      if (!li || !currentResult) return;
      const idx = Number(li.dataset.idx);
      currentResult.checklist.items[idx].done = e.target.checked;
      li.classList.toggle('done', e.target.checked);
      updateCheckProgress();
    });
  }
  const btnICS = $('#btnICS');
  if (btnICS) btnICS.onclick = () => {
    if (!currentResult?.ics) return;
    const name = `공모전_마감_${(currentResult.fields.title?.value || 'contest').replace(/[\\/:*?"<>|]/g, '').slice(0, 40)}.ics`;
    const blob = new Blob([currentResult.ics], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    toast('.ics 파일을 저장했습니다');
  };
  const btnCopy = $('#btnCopyJson');
  if (btnCopy) btnCopy.onclick = async () => {
    if (!currentResult) return;
    const out = { title: currentResult.fields.title?.value, judgment: currentResult.judgment, fields: currentResult.fields, classification: currentResult.classification, duplicate: currentResult.duplicate, priority: currentResult.priority };
    try { await navigator.clipboard.writeText(JSON.stringify(out, null, 2)); toast('결과 JSON을 복사했습니다'); }
    catch { toast('클립보드 복사 실패'); }
  };
  const btnTrace = $('#btnTrace');
  if (btnTrace) btnTrace.onclick = () => { const pre = $('#tracePre'); pre.style.display = pre.style.display === 'none' ? 'block' : 'none'; };
}

/* ---------------- History ---------------- */
function pushHistory(result, text) {
  const item = {
    id: 'h' + Date.now(),
    ts: new Date().toISOString(),
    title: result.fields.title?.value || '제목 미확인',
    label: result.judgment.label,
    verdict: result.judgment.verdict,
    text: text.slice(0, 4000),
  };
  history = [item, ...history.filter((h) => h.title !== item.title)].slice(0, 8);
  localStorage.setItem(LS.history, JSON.stringify(history));
  renderHistory();
}
function renderHistory() {
  const wrap = $('#historyWrap');
  if (!history.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = 'block';
  $('#historyList').innerHTML = history.map((h) => `<li data-id="${h.id}"><span class="tag ${h.verdict === 'blocked' ? 'red' : h.verdict === 'check' ? 'amber' : 'green'}">${escapeHtml(h.label)}</span><span>${escapeHtml(h.title)}</span><span class="ts">${new Date(h.ts).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></li>`).join('');
  $$('#historyList li').forEach((li) => li.addEventListener('click', () => {
    const h = history.find((x) => x.id === li.dataset.id);
    if (!h) return;
    $('#noticeInput').value = h.text;
    runAnalyze();
  }));
}

/* ---------------- Radar ---------------- */
function prizeAmount(it) {
  const s = (it.prize || '') + ' ' + (it.fee || '');
  let max = 0;
  const re = /([0-9][0-9,.]*)\s*(억|만)\s?원/g;
  let m;
  while ((m = re.exec(s))) {
    const n = Number(m[1].replace(/,/g, ''));
    if (isNaN(n)) continue;
    const won = m[2] === '억' ? n * 1e8 : n * 1e4;
    if (won > max) max = won;
  }
  const usd = s.match(/\$\s?([0-9][0-9,]{2,})/);
  if (usd) max = Math.max(max, Number(usd[1].replace(/,/g, '')) * 1350);
  return max;
}

function renderRadar() {
  const q = ($('#radarSearch').value || '').toLowerCase();
  const track = $('#radarTrack').value;
  const sort = $('#radarSort').value;
  const openOnly = $('#radarOpenOnly').checked;
  const today = new Date();
  let rows = dataset.filter((it) => {
    if (track && normalizeTrack(it.track) !== track) return false;
    if (q && !(`${it.title} ${it.host} ${it.deliverable} ${it.track}`.toLowerCase().includes(q))) return false;
    if (openOnly) { const dd = ddayFrom(it.deadline, today); if (dd == null || dd < 0) return false; }
    return true;
  });
  const withDD = rows.map((it) => ({ ...it, dd: ddayFrom(it.deadline, today), amt: prizeAmount(it) }));
  if (sort === 'deadline') withDD.sort((a, b) => (a.dd == null ? 99999 : a.dd) - (b.dd == null ? 99999 : b.dd));
  if (sort === 'prize') withDD.sort((a, b) => b.amt - a.amt);
  if (sort === 'title') withDD.sort((a, b) => a.title.localeCompare(b.title, 'ko'));

  $('#radarCount').textContent = `${withDD.length} / ${dataset.length}건`;
  $('#radarBody').innerHTML = withDD.map((it) => {
    let dd = '—';
    let cls = 'past';
    if (it.dd != null) {
      dd = it.dd < 0 ? '마감' : it.dd === 0 ? 'D-DAY' : `D-${it.dd}`;
      cls = it.dd < 0 ? 'past' : it.dd <= 3 ? 'soon' : it.dd <= 7 ? 'mid' : 'far';
    }
    const mark = marks[it.id] || '';
    return `<tr>
      <td><span class="dday ${cls}">${dd}</span></td>
      <td><b>${escapeHtml(it.title)}</b><br/><span class="hint">${escapeHtml(it.host || '')}</span></td>
      <td><span class="tag">${escapeHtml(normalizeTrack(it.track))}</span></td>
      <td style="white-space:nowrap">${escapeHtml(String(it.deadline || '미확인'))}</td>
      <td>${escapeHtml((it.prize || '').slice(0, 90))}</td>
      <td>${escapeHtml((it.deliverable || '').slice(0, 110))}</td>
      <td style="white-space:nowrap">
        <button class="btn small" data-mark="star" data-id="${escapeHtml(it.id)}" title="관심 표시">${mark === 'star' ? '★' : '☆'}</button>
        <button class="btn small" data-mark="done" data-id="${escapeHtml(it.id)}" title="지원 완료 표시">${mark === 'done' ? '✓' : '○'}</button>
      </td>
    </tr>`;
  }).join('') || `<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--ink-3)">검색 결과가 없습니다.</td></tr>`;

  $$('#radarBody button[data-mark]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.id;
    const kind = b.dataset.mark;
    marks[id] = marks[id] === kind ? '' : kind;
    if (!marks[id]) delete marks[id];
    localStorage.setItem(LS.marks, JSON.stringify(marks));
    renderRadar();
  }));
}

init();
