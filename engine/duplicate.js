// DuplicateGuard agent — checks whether a notice was already tracked / submitted.

import { compact, charNgrams } from './text.js';

function bigramSet(s) {
  return new Set(charNgrams(s, 2));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (big.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function titleScore(aTitle, bTitle) {
  const a = compact(aTitle);
  const b = compact(bTitle);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))) return 0.92;
  return jaccard(bigramSet(a), bigramSet(b));
}

export function duplicateCheck(input, dataset) {
  const title = typeof input === 'string' ? input : (input.title || '');
  const host = typeof input === 'string' ? '' : (input.host || '');
  const items = dataset || [];
  const scored = items.map((it) => {
    let score = titleScore(title, it.title || '');
    if (host && it.host && compact(host) && compact(it.host)) {
      const hs = jaccard(bigramSet(compact(host)), bigramSet(compact(it.host)));
      if (hs > 0.5) score = Math.min(1, score + 0.15);
    }
    return { id: it.id, title: it.title, host: it.host, deadline: it.deadline, url: it.url, score: Number(score.toFixed(3)) };
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 3);
  const best = top[0] || { score: 0 };
  let status = 'new';
  if (best.score >= 0.55) status = 'duplicate';
  else if (best.score >= 0.3) status = 'similar';
  return {
    status,
    label: status === 'duplicate' ? '중복 가능성 높음' : status === 'similar' ? '유사 공고 있음' : '신규 공고',
    matches: top,
  };
}
