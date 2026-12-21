// ChecklistPlanner agent — turns extracted requirements into an actionable checklist and .ics file.

import { parseISO, pad2 } from './text.js';

function icsDate(d) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
}

export function buildChecklist(fields, judgment) {
  const items = [];
  const push = (category, text) => items.push({ id: `t${items.length + 1}`, category, text, done: false });
  const dv = fields.deliverables || { channels: [], docs: [], media: [], constraints: [], signature: false };

  push('필수', '공고 원문에서 참가 자격·제출 형식·마감 시각을 다시 확인');
  if ((dv.channels || []).includes('이메일')) {
    push('제출', '메일 제목·첨부 파일명 형식을 공고에 맞춰 이메일 제출');
    push('제출', '첨부 파일 용량 제한 확인 후 발송, 보낸편지함에서 전송 확인');
  }
  if ((dv.channels || []).includes('구글폼') || (dv.channels || []).includes('네이버폼')) {
    push('제출', '폼 접속 → 필수 항목 입력 → 제출 완료 화면 캡처');
  }
  if ((dv.channels || []).includes('홈페이지/링크')) {
    push('제출', '접수 페이지 로그인 후 신청서·파일 업로드, 접수번호 저장');
  }
  if ((dv.channels || []).includes('방문/우편')) {
    push('제출', '방문·우편 접수 일정과 제출처 주소 확인');
  }
  for (const doc of dv.docs || []) {
    if (doc === '참가신청서') push('서류', '참가신청서 작성·제출');
    if (doc === '개인정보 동의서') push('서류', '개인정보 수집·이용 동의서 작성 및 동의');
    if (doc === '작품설명서') push('서류', '작품설명서 작성 (글자 수·분량 제한 확인)');
    if (doc === '제안서/기획서') push('서류', '제안서·기획서 작성 (지정 양식·분량 확인)');
    if (doc === 'AI 활용 내역') push('서류', '사용한 AI 도구와 활용 내역 작성');
    if (doc === '자필 서명') push('서류', '자필 서명 날인 (보관된 서명은 응모마다 서로 다른 것을 사용)');
    if (doc === '재학·경력 증명') push('서류', '재학·경력 증명서 준비');
    if (doc === '저작권·활용 동의') push('서류', '저작권·홍보 활용 동의서 확인 및 서명');
  }
  for (const m of dv.media || []) {
    if (m === '영상') push('작품', '영상 규격 확인 (해상도·길이·용량·자막·AI 표기)');
    if (m === '이미지') push('작품', '이미지 규격 확인 (해상도·비율·용량·파일 형식)');
    if (m === '음악') push('작품', '음원 길이·형식(MP3/WAV) 및 가사·설명 확인');
    if (m === '문서') push('작품', '문서 파일 형식(PDF/HWP/PPT) 변환 및 파일명 규칙 확인');
  }
  for (const c of (dv.constraints || []).slice(0, 5)) push('규격', `규격 준수 — ${c}`);
  push('마감', '마감 D-2·D-1 알림 설정 (.ics 다운로드)');
  push('마감', '제출 완료 화면·접수번호·메시지 ID 캡처 보관');

  return { items, total: items.length };
}

export function buildICS({ title, deadline, url, description }) {
  const d = deadline ? parseISO(deadline) : null;
  if (!d) return null;
  const end = new Date(d.getTime() + 30 * 60000);
  const uid = `contestlens-${d.getTime()}@contestlens.local`;
  const desc = (description || '공모전 마감').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ContestLens//Contest Deadline//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(d)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:[공모전 마감] ${String(title || '공모전').replace(/[,;\\]/g, ' ')}`,
    `DESCRIPTION:${desc}`,
    url ? `URL:${url}` : null,
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    'DESCRIPTION:공모전 마감 하루 전',
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    'DESCRIPTION:공모전 마감 2시간 전',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n');
}
