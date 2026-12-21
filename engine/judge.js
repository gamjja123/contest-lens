// EligibilityJudge agent — compares extracted requirements against the user's profile.

import { parseISO, formatWon, ddayFrom } from './text.js';

export const DEFAULT_PROFILE = {
  name: '나',
  job: '무역',
  student: true,
  education: '한양사이버대학교 재학',
  individualOnly: true,
  maxFee: 0,
  allowOffline: false,
  age: 30,
  region: '전북 군산 (주민등록 서울)',
  preferredTracks: ['아이디어·정책', '국내 해커톤', '글로벌 해커톤'],
  notes: '무료 대회만 기본, 오프라인 참석 필수 대회 제외, 개인 참가',
};

export function judgeEligibility(fields, profile = DEFAULT_PROFILE, now = new Date()) {
  const findings = [];
  const add = (level, code, title, detail, evidence) => findings.push({ level, code, title, detail, evidence: evidence || '' });

  // 1) Offline attendance
  const offline = fields.offline || { required: null, evidences: [] };
  if (offline.required === true) {
    if (profile.allowOffline) add('ok', 'offline', '오프라인 참석 허용 설정', '오프라인 참석이 있는 대회까지 허용한 프로필입니다.', offline.evidences[0]);
    else add('block', 'offline', '오프라인 참석 필수', '시상식·대면 발표·집체 교육 등 오프라인 참석이 필수로 읽혔습니다. 기준상 제외 대상입니다.', offline.evidences[0]);
  } else if (offline.required === false) {
    add('ok', 'offline', '온라인 진행', '온라인 심사·시상 등 비대면 진행 문구를 확인했습니다.', offline.evidences[0]);
  } else {
    add('warn', 'offline-unknown', '오프라인 여부 미확인', '참석 필수 문구를 찾지 못했습니다. 공고 원문에서 발표·시상 일정을 확인하세요.');
  }

  // 2) Fee
  const fee = fields.fee || { value: null, label: '미확인' };
  if (fee.value === 0) {
    add('ok', 'fee', '참가비 무료', '무료 대회입니다.', fee.evidence);
  } else if (fee.value == null) {
    add('warn', 'fee-unknown', '참가비 미확인', '참가비 문구를 찾지 못했습니다. 접수 페이지에서 확인하세요.');
  } else if (fee.value <= profile.maxFee) {
    add('ok', 'fee', '참가비 기준 충족', `참가비 ${formatWon(fee.value)} — 허용 한도(${formatWon(profile.maxFee)}) 이내입니다.`, fee.evidence);
  } else if (fee.value <= 10000) {
    add('warn', 'fee-small', '참가비 있음 (1만 원 이하)', `참가비 ${formatWon(fee.value)} — 결제 전 태안 님 사전 허락이 필요합니다.`, fee.evidence);
  } else {
    add('block', 'fee-high', '참가비 기준 초과', `참가비 ${formatWon(fee.value)} — 무료 기준을 넘어 제외 권장입니다.`, fee.evidence);
  }

  // 3) Student / eligibility
  const el = fields.eligibility || {};
  if (el.studentOnly === true) {
    if (profile.student) add('ok', 'student', '학생 자격 충족', `${profile.education || '재학생'} 프로필과 일치합니다.`, el.evidence[0]);
    else add('block', 'student', '학생만 참가 가능', '재학생만 참가할 수 있는 대회입니다.', el.evidence[0]);
  } else if (el.openToAll) {
    add('ok', 'open', '참가 대상 제한 없음', '누구나·전 국민 등 참가 대상이 열려 있습니다.', el.evidence[0]);
  } else if (!el.studentAllowed && !el.studentOnly) {
    add('warn', 'eligibility-unknown', '참가 자격 미확인', '누구나/학생 등 참가 대상 문구를 찾지 못했습니다.');
  }
  if (el.minAge != null) {
    if (profile.age != null && profile.age < el.minAge) add('block', 'age', '연령 기준 미달', `만 ${el.minAge}세 이상 대상입니다.`, el.evidence[0]);
    else add('ok', 'age', '연령 기준 충족', `만 ${el.minAge}세 이상 대상 — 프로필 나이와 부합합니다.`, el.evidence[0]);
  }
  if (el.teamRequired === true) {
    if (profile.individualOnly) add('block', 'team', '팀 참가 필수', '개인(1인) 참가 기준과 맞지 않습니다.', el.evidence[0]);
  } else if (el.teamAllowed) {
    add('ok', 'team', '개인 참가 가능', '개인 또는 팀 참가가 모두 열려 있습니다.', el.evidence[0]);
  }
  if (el.regionLimited === true) {
    add('warn', 'region', '지역·소속 제한 문구 있음', '거주지·재학 대학 등 참가 자격 제한 여부를 공고 원문에서 확인하세요.', el.evidence[0]);
  }

  // 4) Deadline
  const d = fields.deadline && fields.deadline.value ? parseISO(`${fields.deadline.value} ${fields.deadline.time || '23:59'}`) : null;
  if (!d) {
    add('warn', 'deadline-unknown', '마감일 미확인', '마감일을 찾지 못했습니다. 공고 원문을 확인하세요.');
  } else if (d.getTime() < now.getTime()) {
    add('block', 'deadline-passed', '마감 지남', `마감일(${fields.deadline.text})이 이미 지났습니다.`, fields.deadline.evidence);
  } else {
    const dd = ddayFrom(fields.deadline.value, now);
    if (dd <= 2) add('warn', 'deadline-soon', `마감 임박 (D-${dd})`, `마감일 ${fields.deadline.text} — 오늘 안에 착수해야 합니다.`, fields.deadline.evidence);
    else add('ok', 'deadline', `마감 D-${dd}`, `마감일 ${fields.deadline.text}.`, fields.deadline.evidence);
  }

  // 5) Signature requirement note (not a blocker)
  if (fields.deliverables && fields.deliverables.signature) {
    add('ok', 'signature', '서명 필요', '자필 서명·날인이 필요한 서류가 있습니다. 보관된 서명 6종으로 대응할 수 있습니다.', '');
  }

  const blocks = findings.filter((f) => f.level === 'block').length;
  const warns = findings.filter((f) => f.level === 'warn').length;
  const verdict = blocks > 0 ? 'blocked' : warns > 0 ? 'check' : 'eligible';
  const label = verdict === 'blocked' ? '제외 권장' : verdict === 'check' ? '확인 필요' : '참가 가능';
  const score = Math.max(0, Math.min(100, 100 - blocks * 55 - warns * 12));

  return { verdict, label, score, findings, blocks, warns };
}
