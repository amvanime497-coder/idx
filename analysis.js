// Modul analisis teknikal — dipakai bersama oleh server.js (screener) dan index.html (halaman saham)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IDXA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const fmt = (n, d = 0) => n == null || isNaN(n) ? '–' : n.toLocaleString('id-ID', { maximumFractionDigits: d, minimumFractionDigits: d });

  // Fraksi harga BEI
  const tick = p => p < 200 ? 1 : p < 500 ? 2 : p < 2000 ? 5 : p < 5000 ? 10 : 25;
  const tUp = p => Math.ceil(p / tick(p) - 1e-9) * tick(p);
  const tDn = p => Math.floor(p / tick(p) + 1e-9) * tick(p);

  const sma = (a, n) => a.map((_, i) => i < n - 1 ? null : a.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n);
  const ema = (a, n) => { const k = 2 / (n + 1); let e = a[0]; return a.map((x, i) => i ? (e = x * k + e * (1 - k)) : e); };
  function rsi(c, n = 14) {
    let g = 0, l = 0; const o = Array(c.length).fill(null);
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; o[i] = 100 - 100 / (1 + g / (l || 1e-9)); } }
      else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; o[i] = 100 - 100 / (1 + g / (l || 1e-9)); }
    }
    return o;
  }
  function atr(cs, n = 14) {
    const tr = cs.map((x, i) => i ? Math.max(x.h - x.l, Math.abs(x.h - cs[i - 1].c), Math.abs(x.l - cs[i - 1].c)) : x.h - x.l);
    let a = tr.slice(0, n).reduce((s, x) => s + x, 0) / n;
    for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
    return a;
  }

  // cs: [{t,o,h,l,c,v}], newsSum: jumlah sentimen berita (boleh 0)
  function analyze(cs, newsSum) {
    if (!cs || cs.length < 60) return null;
    const c = cs.map(x => x.c), n = c.length - 1, P = c[n];
    const S20 = sma(c, 20), S50 = sma(c, 50), s20 = S20[n], s50 = S50[n];
    const e12 = ema(c, 12), e26 = ema(c, 26), macd = e12.map((x, i) => x - e26[i]), sg = ema(macd, 9), hist = macd[n] - sg[n];
    const R = rsi(c)[n], A = atr(cs);
    const sd = Math.sqrt(c.slice(-20).reduce((s, x) => s + (x - s20) ** 2, 0) / 20), bu = s20 + 2 * sd, bl = s20 - 2 * sd;
    const sup = Math.min(...cs.slice(-20).map(x => x.l)), res = Math.max(...cs.slice(-20).map(x => x.h));
    let sc = 0; const why = [];
    if (P > s20 && s20 > s50) { sc += 2; why.push('Tren naik: harga > MA20 > MA50 (+2)'); }
    else if (P < s20 && s20 < s50) { sc -= 2; why.push('Tren turun: harga < MA20 < MA50 (−2)'); }
    else why.push('Tren campuran/sideways (0)');
    if (hist > 0) { sc += 1; why.push('MACD histogram positif (+1)'); } else { sc -= 1; why.push('MACD histogram negatif (−1)'); }
    if (R < 30) { sc += 1.5; why.push(`RSI ${fmt(R, 0)} oversold, peluang rebound (+1.5)`); }
    else if (R > 70) { sc -= 1.5; why.push(`RSI ${fmt(R, 0)} overbought, rawan koreksi (−1.5)`); }
    else if (R >= 50) { sc += .5; why.push(`RSI ${fmt(R, 0)} momentum sehat (+0.5)`); }
    else why.push(`RSI ${fmt(R, 0)} momentum lemah (0)`);
    if (P <= bl) { sc += 1; why.push('Harga menyentuh Bollinger bawah (+1)'); }
    else if (P >= bu) { sc -= 1; why.push('Harga menyentuh Bollinger atas (−1)'); }
    if (c.length >= 200) {
      const s200 = sma(c, 200)[n];
      if (P > s200) { sc += 1; why.push('Harga di atas MA200, tren jangka panjang naik (+1)'); }
      else { sc -= 1; why.push('Harga di bawah MA200, tren jangka panjang lemah (−1)'); }
    }
    const ns = Math.max(-1.5, Math.min(1.5, (newsSum || 0) * .5));
    if (ns) { sc += ns; why.push(`Sentimen berita ${ns > 0 ? 'positif' : 'negatif'} (${ns > 0 ? '+' : ''}${ns})`); }

    const sig = sc >= 2.5 ? 'BUY' : sc <= -2.5 ? 'SELL' : 'HOLD';
    const L = [];
    let short;
    if (sig === 'BUY' || sig === 'HOLD') {
      const lo = sig === 'BUY' ? tDn(P - .3 * A) : tUp(sup), hi = sig === 'BUY' ? tDn(P) : tUp(sup + .5 * A);
      const stop = tDn(lo - 1.2 * A), t1 = tUp(hi + 1.5 * A), t2 = tUp(hi + 3 * A), risk = hi - stop;
      L.push([sig === 'BUY' ? 'Area BUY' : 'Tunggu BUY di', `${fmt(lo)} – ${fmt(hi)}`], ['Stop loss', fmt(stop)],
        ['Target 1', `${fmt(t1)} (+${fmt((t1 - hi) / hi * 100, 1)}%)`], ['Target 2', `${fmt(t2)} (+${fmt((t2 - hi) / hi * 100, 1)}%)`],
        ['Risk : Reward', `1 : ${fmt((t1 - hi) / risk, 1)} (T1)`], ['Resistance 20 hari', fmt(tUp(res))]);
      short = [['Area', `${fmt(lo)}–${fmt(hi)}`], ['SL', fmt(stop)], ['T1', fmt(t1)]];
    } else {
      L.push(['Area JUAL', `${fmt(tUp(P))} – ${fmt(tUp(P + .5 * A))}`], ['Potensi turun 1', fmt(tDn(P - 1.5 * A))],
        ['Potensi turun 2', fmt(tDn(P - 3 * A))], ['Batal jika tutup di atas', fmt(tUp(res))], ['Support 20 hari', fmt(tDn(sup))]);
      short = [['Jual', `${fmt(tUp(P))}–${fmt(tUp(P + .5 * A))}`], ['Turun 1', fmt(tDn(P - 1.5 * A))], ['Turun 2', fmt(tDn(P - 3 * A))]];
    }
    L.push(['RSI(14)', fmt(R, 0)], ['ATR(14)', fmt(A, 1)], ['MA20 / MA50', `${fmt(s20)} / ${fmt(s50)}`]);
    return { sig, sc, L, why, short, rsi: R, s20: S20, s50: S50 };
  }


  // Sentimen judul berita (kata kunci sederhana, bukan AI): +1 / 0 / -1
  const POS = ['laba naik', 'laba melonjak', 'tumbuh', 'dividen', 'rekor', 'akuisisi', 'buyback', 'melesat', 'menguat', 'naik', 'upgrade', 'target harga', 'net buy', 'ekspansi', 'kontrak baru', 'rekomendasi beli', 'cuan',
    'surge', 'rally', 'soar', 'jump', 'gain', 'record high', 'beat', 'upbeat', 'ceasefire', 'gencatan senjata', 'damai', 'rate cut', 'pangkas suku bunga'];
  const NEG = ['rugi', 'anjlok', 'turun', 'melemah', 'suspensi', 'gugatan', 'korupsi', 'downgrade', 'tekanan', 'net sell', 'jual bersih', 'gagal bayar', 'pkpu', 'denda', 'merosot', 'ambles', 'resesi', 'koreksi',
    'plunge', 'tumble', 'slump', 'crash', 'selloff', 'sell-off', 'fall', 'drop', 'recession', 'default', 'attack', 'serangan', 'perang', 'rudal', 'missile', 'strike', 'sanctions', 'sanksi', 'gempa', 'banjir', 'tsunami', 'erupsi'];
  function senti(t) { t = String(t || '').toLowerCase(); let s = 0; POS.forEach(w => t.includes(w) && s++); NEG.forEach(w => t.includes(w) && s--); return Math.sign(s); }

  return { senti, fmt, tick, tUp, tDn, sma, ema, rsi, atr, analyze };
});