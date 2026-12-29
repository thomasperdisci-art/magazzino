/**
 * MAGAZZINO - collega il sito a questo foglio Google.
 * Incolla tutto in Estensioni > Apps Script, poi segui LEGGIMI.
 */
const FOGLI = {
  Prodotti: ['Codice', 'Nome', 'Altri codici', 'Scorta minima', 'Posizione'],
  Giacenze: ['Codice', 'Codice AIC', 'Nome', 'Lotto', 'Scadenza', 'Quantità'],
  Movimenti: ['ID', 'Data', 'Tipo', 'Codice', 'Codice AIC', 'Nome', 'Lotto', 'Scadenza', 'Numero di serie', 'Quantità', 'Operatore', 'Nota']
};
const M = {}; // posizione di ogni colonna del foglio Movimenti
FOGLI.Movimenti.forEach(function (c, i) { M[c] = i; });
const NUMERI = ['Scorta minima', 'Quantità'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Magazzino')
    .addItem('Prepara i fogli e mostra la chiave', 'preparaEMostraChiave')
    .addItem('Cambia la chiave', 'cambiaChiave').addToUi();
}

function preparaEMostraChiave() {
  prepara_();
  SpreadsheetApp.getUi().alert('La tua chiave (non darla a chi non deve entrare):\n\n' + chiave_());
}

function cambiaChiave() {
  PropertiesService.getScriptProperties().deleteProperty('CHIAVE');
  preparaEMostraChiave();
}

function chiave_() {
  const p = PropertiesService.getScriptProperties();
  let k = p.getProperty('CHIAVE');
  if (!k) { k = Utilities.getUuid().replace(/-/g, ''); p.setProperty('CHIAVE', k); }
  return k;
}

function prepara_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(FOGLI).forEach(function (nome) {
    if (ss.getSheetByName(nome)) return;
    const col = FOGLI[nome], f = ss.insertSheet(nome);
    // testo semplice: così gli zeri iniziali dei codici AIC non spariscono
    col.forEach(function (c, i) {
      f.getRange(1, i + 1, f.getMaxRows(), 1).setNumberFormat(formato_(c));
    });
    f.getRange(1, 1, 1, col.length).setValues([col]).setFontWeight('bold');
    f.setFrozenRows(1);
  });
}

function formato_(c) { return c === 'Data' ? 'dd/mm/yyyy hh:mm' : NUMERI.indexOf(c) >= 0 ? '0' : '@'; }

function doGet() { return json_({ ok: true, messaggio: 'Magazzino attivo. Incolla questo indirizzo nel sito.' }); }

function doPost(e) {
  let r;
  try { r = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, errore: 'Richiesta non valida' }); }
  if (!r || r.chiave !== chiave_()) return json_({ ok: false, tipo: 'chiave', errore: 'Chiave sbagliata' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, tipo: 'riprova', errore: 'Foglio occupato, riprova' });
  try {
    prepara_();
    if (r.azione === 'movimento') movimento_(r.dati || {});
    else if (r.azione === 'prodotto') prodotto_(r.dati || {});
    else if (r.azione !== 'stato') throw new Errore_('Azione sconosciuta');
    return json_(Object.assign({ ok: true }, stato_()));
  } catch (x) {
    // gli errori di Google sono temporanei: il sito riprova. Quelli di regola no.
    return json_({ ok: false, tipo: x instanceof Errore_ ? 'regola' : 'riprova', errore: String(x.message || x) });
  } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

class Errore_ extends Error {}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function foglio_(n) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n); }

function righe_(n) {
  const f = foglio_(n), u = f.getLastRow();
  return u < 2 ? [] : f.getRange(2, 1, u - 1, FOGLI[n].length).getValues();
}

function scrivi_(n, riga, valori) {
  if (!valori.length) return;
  const f = foglio_(n), col = FOGLI[n], manca = riga + valori.length - 1 - f.getMaxRows();
  if (manca > 0) f.insertRowsAfter(f.getMaxRows(), manca);
  const g = f.getRange(riga, 1, valori.length, col.length);
  g.setNumberFormats(valori.map(function () { return col.map(formato_); }));
  g.setValues(valori);
}

function testo_(v, max) {
  const s = String(v == null ? '' : v).replace(/[\x00-\x1f]/g, ' ').trim().slice(0, max || 80);
  return s.replace(/^[=+]+/, ''); // niente formule scritte dal sito
}

function scadenza_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  return testo_(v, 10);
}

function prodotti_() {
  return righe_('Prodotti').map(function (r) {
    return { codice: testo_(r[0]), nome: testo_(r[1], 160), altri: testo_(r[2], 400), minimo: Number(r[3]) || 0, posizione: testo_(r[4]) };
  });
}

function aic_(p) { return [p.codice].concat(p.altri.split(/[\s,;]+/)).find(function (c) { return /^\d{9}$/.test(c); }) || ''; }

function prodotto_(d) {
  const p = [testo_(d.codice), testo_(d.nome, 160), testo_(d.altri, 400), Math.max(0, Math.floor(Number(d.minimo) || 0)), testo_(d.posizione)];
  if (!p[0] || !p[1]) throw new Errore_('Servono codice e nome');
  const i = prodotti_().findIndex(function (x) { return x.codice === p[0]; });
  scrivi_('Prodotti', i < 0 ? foglio_('Prodotti').getLastRow() + 1 : i + 2, [p]);
  if (i >= 0) giacenze_(true);
}

function movimento_(d) {
  const id = testo_(d.id), tipo = d.tipo, q = Number(d.quantita);
  if (!id) throw new Errore_('Movimento senza ID');
  const mov = righe_('Movimenti');
  if (mov.some(function (r) { return String(r[0]) === id; })) return; // già registrato: il telefono ha riprovato
  if (['Carico', 'Scarico', 'Conteggio'].indexOf(tipo) < 0) throw new Errore_('Tipo di movimento sconosciuto');
  if (!Number.isInteger(q) || q > 1000000 || q < (tipo === 'Conteggio' ? 0 : 1)) throw new Errore_('Quantità non valida');
  const seriale = q === 1 && tipo !== 'Conteggio' ? testo_(d.seriale) : '';
  const cod = testo_(d.codice), lotto = testo_(d.lotto), scad = scadenza_(d.scadenza);
  if (scad && !/^\d{4}-\d{2}-\d{2}$/.test(scad)) throw new Errore_('Scadenza non valida');
  let p = prodotti_().find(function (x) { return x.codice === cod; });
  if (!p) {
    if (!d.prodotto || testo_(d.prodotto.codice) !== cod) throw new Errore_('Prodotto non presente nel foglio Prodotti');
    if (tipo === 'Scarico') throw new Errore_('Prodotto nuovo: prima serve un carico');
  }
  const g = giacenze_(false).find(function (x) { return x.codice === cod && x.lotto === lotto && x.scadenza === scad; });
  const ora = g ? g.quantita : 0;
  if (tipo === 'Scarico' && q > ora) throw new Errore_('In magazzino ce ne sono ' + ora + ', non puoi scaricarne ' + q);
  if (seriale) { // ogni confezione ha il suo numero: non si carica o scarica due volte
    const saldo = mov.reduce(function (s, r) { return String(r[M['Codice']]) === cod && String(r[M['Numero di serie']]) === seriale ? s + Number(r[M['Quantità']]) : s; }, 0);
    if (tipo === 'Carico' && saldo > 0) throw new Errore_('Questa confezione è già stata caricata');
    if (tipo === 'Scarico' && saldo < 0) throw new Errore_('Questa confezione è già stata scaricata');
  }
  if (!p) { prodotto_(d.prodotto); p = prodotti_().find(function (x) { return x.codice === cod; }); }
  const aicLetto = /^\d{9}$/.test(d.aic || '') ? d.aic : '';
  if (aicLetto && !aic_(p)) { p.altri = (p.altri + ' ' + aicLetto).trim(); prodotto_(p); }
  const diff = tipo === 'Carico' ? q : tipo === 'Scarico' ? -q : q - ora;
  const quando = new Date(d.data);
  scrivi_('Movimenti', foglio_('Movimenti').getLastRow() + 1, [[id, isNaN(quando) ? new Date() : quando, tipo, cod, aicLetto || aic_(p), p.nome, lotto, scad, seriale, diff, testo_(d.operatore), testo_(d.nota, 300)]]);
  giacenze_(true);
}

/* Le giacenze sono sempre la somma dei movimenti: il foglio Giacenze viene riscritto. */
function giacenze_(riscrivi) {
  const tot = {}, nomi = {}, aic = {};
  prodotti_().forEach(function (p) { nomi[p.codice] = p.nome; aic[p.codice] = aic_(p); });
  righe_('Movimenti').forEach(function (r) {
    if (r[M['Codice']] === '') return;
    const g = { codice: String(r[M['Codice']]), lotto: String(r[M['Lotto']]), scadenza: scadenza_(r[M['Scadenza']]) }, k = JSON.stringify(g);
    if (!tot[k]) { tot[k] = g; g.quantita = 0; g.nome = nomi[g.codice] || String(r[M['Nome']]); }
    tot[k].quantita += Number(r[M['Quantità']]) || 0;
  });
  const l = Object.keys(tot).map(function (k) { return tot[k]; }).filter(function (g) { return g.quantita !== 0; })
    .sort(function (a, b) { return a.nome.localeCompare(b.nome) || (a.scadenza || '9').localeCompare(b.scadenza || '9'); });
  if (riscrivi) {
    const f = foglio_('Giacenze');
    if (f.getLastRow() > 1) f.getRange(2, 1, f.getLastRow() - 1, FOGLI.Giacenze.length).clearContent();
    scrivi_('Giacenze', 2, l.map(function (g) { return [g.codice, aic[g.codice] || '', g.nome, g.lotto, g.scadenza, g.quantita]; }));
  }
  return l;
}

function stato_() {
  return {
    prodotti: prodotti_().filter(function (p) { return p.codice; }),
    giacenze: giacenze_(false).map(function (g) { return { codice: g.codice, lotto: g.lotto, scadenza: g.scadenza, quantita: g.quantita }; }),
    movimenti: righe_('Movimenti').slice(-100).reverse().map(function (r) {
      return { id: String(r[0]), data: r[1] instanceof Date ? r[1].toISOString() : '', tipo: String(r[M['Tipo']]), codice: String(r[M['Codice']]), nome: String(r[M['Nome']]), seriale: String(r[M['Numero di serie']]),
        lotto: String(r[M['Lotto']]), scadenza: scadenza_(r[M['Scadenza']]), quantita: Number(r[M['Quantità']]) || 0, operatore: String(r[M['Operatore']]) };
    })
  };
}
