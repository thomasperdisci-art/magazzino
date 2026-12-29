/* Regole del magazzino: lettura codici, scadenze, calcolo giacenze. Nessun accesso alla pagina. */
const Logica = (() => {
  const GS = '\x1d';
  // Application Identifier GS1 usati sulle confezioni: lunghezza fissa, oppure 0 = variabile
  const AI = { '01':14,'02':14,'11':6,'12':6,'13':6,'15':6,'16':6,'17':6,'20':2,'10':0,'21':0,'22':0,'30':0,'37':0,
    '240':0,'241':0,'710':0,'711':0,'712':0,'713':0,'714':0,'715':0,'716':0 };

  function checkGtin(s) {
    if (!/^\d{8}$|^\d{12,14}$/.test(s)) return false;
    let t = 0;
    for (let i = s.length - 2, p = 3; i >= 0; i--, p = 4 - p) t += +s[i] * p;
    return (10 - t % 10) % 10 === +s[s.length - 1];
  }
  const normGtin = s => s.length === 14 && s[0] === '0' ? s.slice(1) : s.length === 12 ? '0' + s : s;

  function dataGs1(s) { // AAMMGG; giorno 00 = fine mese
    const a = 2000 + +s.slice(0, 2), m = +s.slice(2, 4), g = +s.slice(4, 6);
    return iso(a, m, g || ultimo(a, m));
  }
  const ultimo = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
  function iso(a, m, g) {
    if (!(m >= 1 && m <= 12 && g >= 1 && g <= ultimo(a, m) && a >= 2000 && a < 2100)) return '';
    return a + '-' + String(m).padStart(2, '0') + '-' + String(g).padStart(2, '0');
  }

  function gs1(s) {
    const out = {};
    while (s) {
      if (s[0] === GS) { s = s.slice(1); continue; }
      const k = [2, 3].map(n => s.slice(0, n)).find(x => x in AI);
      if (!k) break;
      s = s.slice(k.length);
      if (AI[k]) { if (s.length < AI[k]) break; out[k] = s.slice(0, AI[k]); s = s.slice(AI[k]); }
      else { const f = s.indexOf(GS); out[k] = f < 0 ? s : s.slice(0, f); s = f < 0 ? '' : s.slice(f); }
    }
    return out;
  }

  /* Ritorna {codice, altri[], lotto, scadenza}. daCamera=false: i lettori a pistola possono
     perdere i separatori, quindi lotto e AIC si accettano solo se i separatori ci sono. */
  function leggiCodice(grezzo, daCamera) {
    let s = String(grezzo || '').trim().replace(/^\][A-Za-z]\d/, '').replace(/^\x1d+/, '');
    const r = { codice: '', altri: [], aic: '', lotto: '', scadenza: '', seriale: '' };
    if (/^01\d{14}/.test(s) && s.length > 16 && checkGtin(s.slice(2, 16))) {
      if (daCamera || s.includes(GS)) {
        const g = gs1(s);
        r.codice = normGtin(g['01']);
        r.lotto = (g['10'] || '').trim(); r.seriale = (g['21'] || '').trim();
        if (g['17']) r.scadenza = dataGs1(g['17']);
        if (/^A?\d{9}$/.test(g['716'] || '')) { r.aic = g['716'].slice(-9); r.altri.push(r.aic); }
      } else {
        r.codice = normGtin(s.slice(2, 16));
        if (/^17\d{6}/.test(s.slice(16))) r.scadenza = dataGs1(s.slice(18, 24));
      }
      return r;
    }
    s = s.replace(/[\x00-\x1f]/g, '').toUpperCase();
    if (/^A\d{9}$/.test(s)) s = s.slice(1);          // bollino AIC
    else if (/^\d+$/.test(s) && checkGtin(s)) s = normGtin(s);
    r.codice = s.slice(0, 80);
    if (/^\d{9}$/.test(s)) r.aic = s;
    return r;
  }

  /* "0627", "06/2027", "30/06/2027" -> ISO. '' = vuota, null = non valida */
  function leggiScadenza(t) {
    t = String(t || '').trim();
    if (!t) return '';
    let p = t.split(/\D+/).filter(Boolean);
    if (p.length === 1) {
      const d = p[0];
      p = d.length === 4 ? [d.slice(0, 2), d.slice(2)] : d.length === 6 ? [d.slice(0, 2), d.slice(2)]
        : d.length === 8 ? [d.slice(0, 2), d.slice(2, 4), d.slice(4)] : [];
    }
    if (p.length < 2 || p.length > 3) return null;
    let a = +p[p.length - 1]; const m = +p[p.length - 2];
    if (a < 100) a += 2000;
    return iso(a, m, p.length === 3 ? +p[0] : ultimo(a, m)) || null;
  }
  /* Cerca lotto e scadenza nel testo stampato sulla scatola. */
  const MESI = { GEN:1,JAN:1,FEB:2,MAR:3,APR:4,MAG:5,MAY:5,GIU:6,JUN:6,LUG:7,JUL:7,AGO:8,AUG:8,SET:9,SEP:9,OTT:10,OCT:10,NOV:11,DIC:12,DEC:12 };
  function leggiScritta(testo, annoOra) {
    const t = String(testo || '').toUpperCase().replace(/[|]/g, ' ').replace(/\s+/g, ' ');
    const date = [], anno = a => a.length === 2 ? 2000 + +a : +a;
    const metti = (m, s) => { const a = +s.slice(0, 4); if (s && a >= annoOra - 6 && a <= annoOra + 12) date.push({ s, i: m.index }); };
    let resto = t;
    const cerca = (re, f) => { resto = resto.replace(re, (...x) => { const m = x.slice(0, -2); m.index = x[x.length - 2]; const s = f(m); if (s) metti(m, s); return s ? ' '.repeat(m[0].length) : m[0]; }); };
    const S = ' ?[/.\\- ] ?';
    cerca(new RegExp('(?<!\\d)(\\d{2})' + S + '(\\d{2})' + S + '(20\\d{2})(?!\\d)', 'g'), m => iso(+m[3], +m[2], +m[1]));
    cerca(new RegExp('(?<!\\d)(20\\d{2})' + S + '(\\d{2})' + S + '(\\d{2})(?!\\d)', 'g'), m => iso(+m[1], +m[2], +m[3]));
    cerca(new RegExp('(?<!\\d)(\\d{2})' + S + '(20\\d{2})(?!\\d)', 'g'), m => iso(+m[2], +m[1], ultimo(+m[2], +m[1])));
    cerca(new RegExp('(?<!\\d)(20\\d{2})' + S + '(\\d{2})(?!\\d)', 'g'), m => iso(+m[1], +m[2], ultimo(+m[1], +m[2])));
    cerca(new RegExp('(' + Object.keys(MESI).join('|') + ')[A-Z]*\\.? ?[/.\\-]? ?(20\\d{2}|\\d{2})(?!\\d)', 'g'), m => iso(anno(m[2]), MESI[m[1]], ultimo(anno(m[2]), MESI[m[1]])));
    cerca(/(?<![\d/.\-])(\d{2}) ?[/.\-] ?(\d{2})(?![\d/.\-])/g, m => iso(anno(m[2]), +m[1], ultimo(anno(m[2]), +m[1])));
    // le date di produzione non sono scadenze
    for (const m of t.matchAll(/PROD|FAB|MFG|MFD|MAN\b/g)) { const k = date.filter(d => d.i > m.index && d.i - m.index < 22).sort((a, b) => a.i - b.i)[0]; if (k && !/SCAD|EXP/.test(t.slice(m.index, k.i))) date.splice(date.indexOf(k), 1); }
    const et = [...t.matchAll(/SCAD|EXP|USE BY|VERW|CAD\b/g)].map(m => m.index);
    // la data subito dopo "Scad."; altrimenti la piu lontana (l'altra e la produzione)
    const vicina = et.flatMap(i => date.filter(d => d.i > i && d.i - i < 26)).sort((a, b) => a.i - b.i)[0];
    const scadenza = (vicina || date.slice().sort((a, b) => b.s.localeCompare(a.s))[0] || {}).s || '';
    const l = [...t.matchAll(/(?:\bLOTTO|\bLOT|\bBATCH|\bL(?=[.:]))(?: ?N[.°])?[ .:]*([A-Z0-9][A-Z0-9\-\/]{2,17})/g)].map(m => m[1]).find(x => /\d/.test(x) && !/^\d{2}\/\d{2,4}$/.test(x));
    return { lotto: l || '', scadenza };
  }
  const mostraData = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
  const giorni = (s, oggi) => Math.round((Date.parse(s) - Date.parse(oggi)) / 864e5);
  const oggi = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };

  const elenco = s => String(s || '').split(/[\s,;]+/).filter(Boolean);
  const trova = (prodotti, codici) =>
    prodotti.find(p => codici.includes(p.codice)) || prodotti.find(p => elenco(p.altri).some(c => codici.includes(c)));

  const chiave = g => [g.codice, g.lotto, g.scadenza].join('|');
  function applica(giacenze, m) {
    const out = giacenze.map(g => ({ ...g }));
    let g = out.find(x => chiave(x) === chiave(m));
    if (!g) out.push(g = { codice: m.codice, lotto: m.lotto, scadenza: m.scadenza, quantita: 0 });
    g.quantita = m.tipo === 'Conteggio' ? m.quantita : g.quantita + (m.tipo === 'Scarico' ? -m.quantita : m.quantita);
    return out.filter(x => x.quantita !== 0);
  }
  // prima ciò che scade prima; senza scadenza in fondo
  const ordina = l => l.slice().sort((a, b) => (a.scadenza || '9').localeCompare(b.scadenza || '9') || a.lotto.localeCompare(b.lotto));

  return { leggiCodice, leggiScadenza, leggiScritta, mostraData, giorni, oggi, elenco, trova, chiave, applica, ordina, checkGtin };
})();
if (typeof module !== 'undefined') module.exports = Logica;
