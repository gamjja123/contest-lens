// TrackClassifier agent — a tiny in-browser ML model (TF-IDF char n-grams + weighted kNN)
// trained on the bundled public contest dataset (data/radar.json, 56 contests).
// No API key required: this runs fully in the browser.

import { charNgrams } from './text.js';

export function normalizeTrack(track) {
  const t = track || '';
  if (t.includes('해커톤')) return '해커톤';
  if (t.includes('네이밍') || t.includes('슬로건')) return '네이밍·슬로건';
  if (t.includes('음악')) return 'AI 음악';
  if (t.includes('이미지') || t.includes('포스터') || t.includes('캐릭터')) return 'AI 이미지·콘텐츠';
  if (t.includes('영상') || t.includes('숏폼') || t.includes('UCC')) return 'AI 영상·숏폼';
  return '아이디어·정책';
}

function termFreq(ngrams) {
  const tf = new Map();
  for (const g of ngrams) tf.set(g, (tf.get(g) || 0) + 1);
  return tf;
}

export class TrackClassifier {
  constructor(dataset) {
    this.docs = [];
    this.df = new Map();
    this.idf = new Map();
    this.N = 0;
    this.labels = [];
    if (dataset && dataset.length) this.fit(dataset);
  }

  fit(dataset) {
    const raw = dataset.map((it) => ({
      title: it.title || '',
      label: normalizeTrack(it.track),
      text: `${it.title || ''} ${it.track || ''} ${it.host || ''}`,
      id: it.id,
    }));
    this.N = raw.length;
    const dfs = new Map();
    for (const d of raw) {
      const tf = termFreq(charNgrams(d.text, 2));
      d.tf = tf;
      for (const g of tf.keys()) dfs.set(g, (dfs.get(g) || 0) + 1);
    }
    for (const [g, c] of dfs) this.idf.set(g, Math.log((1 + this.N) / (1 + c)) + 1);
    this.docs = raw.map((d) => ({ ...d, vec: this.vectorizeTf(d.tf) }));
    this.labels = [...new Set(this.docs.map((d) => d.label))];
  }

  vectorizeTf(tf) {
    const vec = new Map();
    let norm = 0;
    for (const [g, c] of tf) {
      const w = (1 + Math.log(c)) * (this.idf.get(g) || Math.log(1 + this.N) + 1);
      if (w > 0) {
        vec.set(g, w);
        norm += w * w;
      }
    }
    norm = Math.sqrt(norm) || 1;
    for (const [g, w] of vec) vec.set(g, w / norm);
    return vec;
  }

  vectorize(text) {
    return this.vectorizeTf(termFreq(charNgrams(text, 2)));
  }

  static cosine(a, b) {
    let dot = 0;
    const [small, big] = a.size <= b.size ? [a, b] : [b, a];
    for (const [g, w] of small) {
      const w2 = big.get(g);
      if (w2) dot += w * w2;
    }
    return dot;
  }

  classify(text, k = 5) {
    if (!this.docs.length) return { label: '미분류', confidence: 0, neighbors: [] };
    const q = this.vectorize(text || '');
    const scored = this.docs.map((d) => ({ id: d.id, title: d.title, label: d.label, score: TrackClassifier.cosine(q, d.vec) }));
    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, k);
    const votes = new Map();
    let total = 0;
    for (const s of top) {
      const w = Math.pow(s.score, 2) + 1e-6;
      votes.set(s.label, (votes.get(s.label) || 0) + w);
      total += w;
    }
    let label = top[0].label;
    let best = -1;
    for (const [l, w] of votes) {
      if (w > best) { best = w; label = l; }
    }
    return {
      label,
      confidence: total ? best / total : 0,
      neighbors: top.slice(0, 3).map((s) => ({ title: s.title, label: s.label, score: Number(s.score.toFixed(3)) })),
      votes: Object.fromEntries([...votes].map(([l, w]) => [l, Number((w / total).toFixed(2))])),
    };
  }
}
