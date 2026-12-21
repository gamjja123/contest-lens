// Shared Korean text helpers for ContestLens.
// Pure ES module — runs in the browser without any build step.

export function norm(s) {
  return (s || '').replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

export function lines(s) {
  return norm(s).split('\n').map((l) => l.trim()).filter(Boolean);
}

export function snippet(text, index, length, pad = 28) {
  const start = Math.max(0, index - pad);
  const end = Math.min(text.length, index + length + pad);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\n/g, ' ') + (end < text.length ? '…' : '');
}

// strip punctuation and collapse whitespace, keep Korean/ASCII letters/digits
export function compact(s) {
  return (s || '').toLowerCase().replace(/[^0-9a-z가-힣]+/g, '');
}

// character n-grams over a compacted string
export function charNgrams(s, n = 2) {
  const c = compact(s);
  const out = [];
  if (c.length < n) {
    if (c.length) out.push(c);
    return out;
  }
  for (let i = 0; i <= c.length - n; i++) out.push(c.slice(i, i + n));
  return out;
}

export function tokens(s) {
  return (s || '').toLowerCase().split(/[^0-9a-z가-힣]+/).filter((t) => t.length >= 2);
}

// "2026-12-31 18:00" → Date in local time
export function parseISO(deadline) {
  if (!deadline) return null;
  const m = String(deadline).match(/(\d{4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})(?:\s*(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4] ? Number(m[4]) : 23, m[5] ? Number(m[5]) : 59);
  return isNaN(d.getTime()) ? null : d;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatKST(date) {
  if (!date) return '미확인';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function ddayFrom(deadlineStr, now = new Date()) {
  const d = parseISO(deadlineStr);
  if (!d) return null;
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((b - a) / 86400000);
}

export function formatWon(n) {
  if (n == null || isNaN(n)) return '미확인';
  if (n === 0) return '무료';
  if (n >= 100000000) return (n / 100000000).toFixed(n % 100000000 === 0 ? 0 : 1) + '억 원';
  if (n >= 10000) return Math.round(n / 10000).toLocaleString('ko-KR') + '만 원';
  return n.toLocaleString('ko-KR') + '원';
}

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
