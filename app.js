/* Interfaccia del magazzino */
(() => {
  const L = Logica;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const leggi = (k, d) => { try { return JSON.parse(localStorage.getItem('mag.' + k)) ?? d; } catch { return d; } };
  const salva = (k, v) => { try { localStorage.setItem('mag.' + k, JSON.stringify(v)); return true; } catch { return false; } };
  const nuovoId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

  let conf = { url: '', chiave: '', operatore: '', giorni: 90, modo: 'Carico', ...leggi('conf', {}) };
  let base = leggi('stato', { prodotti: [], giacenze: [], movimenti: [] });
  let coda = leggi('coda', []);          // operazioni non ancora arrivate al foglio
  let vista = 'scansiona', filtro = 'tutti', errColl = '', inCorso = false;

  /* ---------- dati: foglio + operazioni in attesa ---------- */
  function dati() {
    let prodotti = base.prodotti.slice(), giacenze = base.giacenze;
    const metti = p => { const i = prodotti.findIndex(x => x.codice === p.codice); if (i < 0) prodotti.push(p); else prodotti[i] = p; };
    for (const o of coda) {
      if (o.errore) continue;
      if (o.azione === 'prodotto') metti(o.dati);
      else {
        if (o.dati.prodotto && !prodotti.some(p => p.codice === o.dati.codice)) metti(o.dati.prodotto);
        giacenze = L.applica(giacenze, o.dati);
      }
    }
    return { prodotti, giacenze };
  }

  async function chiama(azione, d, c = conf) {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 45000);
    try {
      // text/plain: evita il controllo preliminare che Apps Script non sa gestire
      const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ chiave: c.chiave, azione, dati: d }), signal: ctrl.signal });
      return await r.json();
    } finally { clearTimeout(t); }
  }
  function prendi(r) {
    base = { prodotti: r.prodotti, giacenze: r.giacenze, movimenti: r.movimenti };
    salva('stato', base);
  }

  async function sincronizza() {
    if (inCorso || !conf.url) return disegna();
    inCorso = true; errColl = ''; disegna();
    try {
      let o, fatto = false;
      while ((o = coda.find(x => !x.errore))) {
        const r = await chiama(o.azione, o.dati);
        if (r.ok) { coda = coda.filter(x => x !== o); prendi(r); fatto = true; }
        else if (r.tipo === 'regola') o.errore = r.errore;
        else { errColl = r.errore; break; }
        salva('coda', coda); disegna();
      }
      if (!fatto && !errColl) {
        const r = await chiama('stato');
        if (r.ok) prendi(r); else errColl = r.errore;
      }
    } catch { errColl = navigator.onLine === false ? 'Senza rete' : 'Foglio non raggiungibile'; }
    inCorso = false; disegna();
  }
  function accoda(azione, d) {
    coda.push({ azione, dati: d });
    if (!salva('coda', coda)) avviso('Memoria del browser bloccata: non chiudere la pagina finché non è inviato');
    disegna(); sincronizza();
  }

  /* ---------- disegno ---------- */
  function disegna() {
    const s = $('#sync'), att = coda.filter(o => !o.errore).length, ko = coda.length - att;
    s.className = ko || errColl || !conf.url ? 'male' : '';
    s.textContent = !conf.url ? 'Collega il foglio' : ko ? ko + ' da sistemare' : inCorso ? 'Aggiorno…'
      : errColl ? errColl + (att ? ', ' + att + ' in attesa' : '') : 'Aggiornato';
    if (vista === 'prodotti') disegnaProdotti();
    if (vista === 'movimenti') disegnaMovimenti();
  }
  function classeScad(g) {
    if (!g.scadenza) return '';
    const n = L.giorni(g.scadenza, L.oggi());
    return n < 0 ? 'scaduto' : n <= conf.giorni ? 'presto' : '';
  }
  const lottoHtml = g => `<span class="scad">${g.scadenza ? L.mostraData(g.scadenza) : 'Senza data'}</span><span class="n">${g.lotto ? 'Lotto ' + esc(g.lotto) : 'Senza lotto'}${classeScad(g) === 'scaduto' ? ', scaduto' : ''}</span><span class="q">${g.quantita}</span>`;

  function disegnaProdotti() {
    const d = dati(), q = $('#cerca').value.trim().toLowerCase();
    const voci = d.prodotti.map(p => {
      const lotti = L.ordina(d.giacenze.filter(g => g.codice === p.codice));
      return { p, lotti, tot: lotti.reduce((a, g) => a + g.quantita, 0) };
    }).sort((a, b) => a.p.nome.localeCompare(b.p.nome, 'it'));
    const F = {
      tutti: ['Tutti', () => true],
      presto: ['In scadenza', v => v.lotti.some(g => classeScad(g) === 'presto')],
      scaduti: ['Scaduti', v => v.lotti.some(g => classeScad(g) === 'scaduto')],
      scorta: ['Sotto scorta', v => v.p.minimo > 0 && v.tot < v.p.minimo]
    };
    $('#filtri').innerHTML = Object.entries(F).map(([k, [n, f]]) => `<button type="button" data-filtro="${k}" aria-pressed="${k === filtro}">${n} ${voci.filter(f).length}</button>`).join('');
    const vis = voci.filter(F[filtro][1]).filter(v => !q || [v.p.nome, v.p.codice, v.p.altri, v.p.posizione, ...v.lotti.map(g => g.lotto)].join(' ').toLowerCase().includes(q));
    $('#lista').innerHTML = vis.map(v => `<button type="button" class="prodotto" data-prodotto="${esc(v.p.codice)}">
      <span class="testa"><strong>${esc(v.p.nome)}</strong><span class="tot">${v.tot}</span></span>
      <span class="info">${esc(v.p.codice)}${v.p.posizione ? ', ' + esc(v.p.posizione) : ''}${v.p.minimo > 0 && v.tot < v.p.minimo ? ` <b>sotto la scorta minima di ${v.p.minimo}</b>` : ''}</span>
      <span class="lotti">${v.lotti.map(g => `<span class="lotto ${classeScad(g)}">${lottoHtml(g)}</span>`).join('')}</span></button>`).join('')
      || (voci.length ? '<p class="vuoto">Nessun prodotto trovato.</p>' : '<div class="vuoto">Il magazzino è vuoto. Scansiona la prima confezione per aggiungerla.<button type="button" class="pieno" data-vista="scansiona">Scansiona</button></div>');
  }

  function rigaMov(m, stato) {
    const n = m.quantita, quando = m.data ? new Date(m.data).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="mov"><div><strong>${esc(m.nome)}</strong><div class="info">${esc(m.tipo)}${m.lotto ? ', lotto ' + esc(m.lotto) : ''}${m.scadenza ? ', scad. ' + L.mostraData(m.scadenza) : ''}</div><div class="info">${stato || quando}${m.operatore ? ', ' + esc(m.operatore) : ''}</div></div><span class="tot ${n < 0 ? 'meno' : ''}">${n > 0 ? '+' : ''}${n}</span></div>`;
  }
  function disegnaMovimenti() {
    const d = dati(), nome = c => d.prodotti.find(p => p.codice === c)?.nome || c;
    const html = coda.map((o, i) => {
      const x = o.dati;
      if (o.errore) return `<div class="mov errore"><strong>${esc(x.nome || x.prodotto?.nome || nome(x.codice))}</strong>
        <div>${o.azione === 'movimento' ? esc(x.tipo) + ' di ' + x.quantita + ' non registrato' : 'Modifica non salvata'}: ${esc(o.errore)}.</div>
        <div class="riga"><button type="button" data-riprova="${i}">Riprova</button><button type="button" data-elimina="${i}">Elimina</button></div></div>`;
      return o.azione === 'movimento' ? rigaMov({ ...x, nome: x.prodotto?.nome || nome(x.codice), quantita: x.tipo === 'Scarico' ? -x.quantita : x.quantita }, 'In attesa di invio') : '';
    }).reverse().join('') + base.movimenti.map(m => rigaMov(m)).join('');
    $('#movimenti').innerHTML = html || '<p class="vuoto">Qui vedrai carichi e scarichi, dal più recente.</p>';
  }

  function mostra(v) {
    vista = v;
    document.querySelectorAll('main>section').forEach(s => s.hidden = s.id !== 'v-' + v);
    document.querySelectorAll('nav button').forEach(b => b.dataset.vista === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    if (v !== 'scansiona') spegni();
    if (v === 'impostazioni') riempiImposta();
    scrollTo(0, 0); disegna();
  }
  let tAvviso;
  function avviso(t, annulla) {
    const a = $('#avviso'), b = a.querySelector('button');
    a.querySelector('span').textContent = t; b.hidden = !annulla;
    b.onclick = () => { a.classList.remove('su'); annulla(); };
    a.classList.add('su'); clearTimeout(tAvviso); tAvviso = setTimeout(() => a.classList.remove('su'), annulla ? 7000 : 3500);
  }

  /* ---------- schede ---------- */
  const scheda = $('#scheda');
  function apri(html) { fermaScritta(); pausa = true; scheda.innerHTML = html; if (!scheda.open) scheda.showModal(); scheda.scrollTop = 0; }
  scheda.addEventListener('close', () => { fermaScritta(); scheda.innerHTML = ''; ultimo = ''; bloccato.t = Date.now(); pausa = false; });
  scheda.addEventListener('click', e => { if (e.target.closest('[data-chiudi]')) scheda.close(); });

  function codiceLetto(grezzo, daCamera) {
    const c = L.leggiCodice(grezzo, daCamera);
    if (!c.codice) return;
    c.daCamera = daCamera;
    const p = L.trova(dati().prodotti, [c.codice, ...c.altri]);
    if (!p) return schedaNuovo(c);
    if (!(daCamera && c.scadenza && conf.modo !== 'chiedi' && automatico(p, c))) schedaMovimento(p, c, false, conf.modo === 'Scarico' ? 'Scarico' : 'Carico');
  }

  /* DataMatrix completo: registra una confezione senza chiedere. false = serve la scheda. */
  function automatico(p, c, nuovo) {
    const t = nuovo ? 'Carico' : conf.modo;
    if (c.seriale) {
      const saldo = base.movimenti.concat(coda.filter(o => o.azione === 'movimento' && !o.errore).map(o => ({ ...o.dati, quantita: o.dati.tipo === 'Scarico' ? -o.dati.quantita : o.dati.quantita })))
        .reduce((s, m) => m.codice === p.codice && m.seriale === c.seriale ? s + m.quantita : s, 0);
      if (t === 'Carico' ? saldo > 0 : saldo < 0) { avviso('Questa confezione è già stata ' + (t === 'Carico' ? 'caricata' : 'scaricata')); return true; }
    }
    if (t === 'Scarico' && !dati().giacenze.some(g => g.codice === p.codice && g.lotto === c.lotto && g.scadenza === c.scadenza && g.quantita > 0)) return false;
    const m = { id: nuovoId(), data: new Date().toISOString(), tipo: t, codice: p.codice, aic: c.aic, lotto: c.lotto, scadenza: c.scadenza, seriale: c.seriale, quantita: 1, operatore: conf.operatore, nota: '' };
    if (nuovo) m.prodotto = p;
    accoda('movimento', m);
    const scaduto = L.giorni(c.scadenza, L.oggi()) < 0;
    avviso((scaduto ? 'SCADUTO. ' : '') + t + ' di 1: ' + p.nome + ', scad. ' + L.mostraData(c.scadenza), () => {
      const { prodotto, ...x } = m;
      accoda('movimento', { ...x, id: nuovoId(), data: new Date().toISOString(), tipo: t === 'Carico' ? 'Scarico' : 'Carico', nota: 'Annullamento' });
      avviso(t + ' annullato');
    });
    return true;
  }

  const campiProdotto = p => `<label for="p-nome">Nome del prodotto</label><input id="p-nome" required maxlength="160" autocomplete="off" value="${esc(p.nome)}">
    <div class="due"><div><label for="p-minimo">Scorta minima</label><input id="p-minimo" type="number" min="0" inputmode="numeric" value="${p.minimo || ''}"></div>
    <div><label for="p-pos">Posizione</label><input id="p-pos" maxlength="80" autocomplete="off" placeholder="Es. Scaffale B2" value="${esc(p.posizione)}"></div></div>`;
  const leggiProdotto = (codice, altri) => ({ codice, altri, nome: $('#p-nome').value.trim(), minimo: Math.max(0, parseInt($('#p-minimo').value) || 0), posizione: $('#p-pos').value.trim() });

  function schedaNuovo(c) {
    const esistenti = dati().prodotti.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    apri(`<form><h2>Prodotto nuovo</h2><p class="info">Codice ${esc(c.codice)}</p>${campiProdotto({ nome: '', minimo: 0, posizione: '' })}
      <div class="azioni"><button type="button" data-chiudi>Annulla</button><button class="pieno">Continua</button></div>
      ${esistenti.length ? `<label for="p-collega" style="margin-top:28px">È un altro codice di un prodotto che hai già?</label>
      <div class="riga"><input id="p-collega" list="p-elenco" placeholder="Cerca il nome" autocomplete="off"><button type="button" id="p-usa">Collega</button></div>
      <datalist id="p-elenco">${esistenti.map(p => `<option value="${esc(p.nome)}">${esc(p.codice)}</option>`).join('')}</datalist><p class="problema" role="alert"></p>` : ''}</form>`);
    scheda.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const p = leggiProdotto(c.codice, c.altri.join(' '));
      if (!p.nome) return;
      if (c.daCamera && c.scadenza && conf.modo === 'Carico') { scheda.close(); automatico(p, c, true); } else schedaMovimento(p, c, true);
    };
    if (esistenti.length) $('#p-usa').onclick = () => {
      const n = $('#p-collega').value.trim().toLowerCase(), t = esistenti.filter(p => p.nome.toLowerCase() === n);
      if (t.length !== 1) { scheda.querySelector('.problema').textContent = t.length ? 'Ci sono più prodotti con questo nome: rinominane uno prima di collegare.' : 'Scegli un prodotto dall’elenco.'; return; }
      const p = { ...t[0], altri: [...new Set([...L.elenco(t[0].altri), c.codice, ...c.altri])].join(' ') };
      accoda('prodotto', p); schedaMovimento(p, c);
    };
  }

  function schedaMovimento(p, c = {}, nuovo = false, tipo = 'Carico') {
    const lotti = L.ordina(dati().giacenze.filter(g => g.codice === p.codice && g.quantita > 0));
    const tot = lotti.reduce((a, g) => a + g.quantita, 0);
    apri(`<form novalidate><h2>${esc(p.nome)}</h2><p class="info">${esc(p.codice)}${p.posizione ? ', ' + esc(p.posizione) : ''}${nuovo ? '' : ', in magazzino ' + tot}</p>
      ${nuovo ? '' : `<div class="scelta" role="radiogroup" aria-label="Operazione">${[['Carico', 'Carico'], ['Scarico', 'Scarico'], ['Conteggio', 'Conteggio']].map(([v, n]) => `<label><input type="radio" name="tipo" value="${v}" ${v === tipo ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>`}
      <div id="m-lotti"></div>
      <div id="m-campi" class="due"><div><label for="m-lotto">Lotto</label><input id="m-lotto" maxlength="80" autocomplete="off" autocapitalize="characters" value="${esc(c.lotto)}"></div>
      <div><label for="m-scad">Scadenza</label><input id="m-scad" autocomplete="off" inputmode="numeric" placeholder="MM/AAAA" value="${L.mostraData(c.scadenza)}"></div></div>
      <div id="ocr"></div><div id="m-attento"></div>
      <label for="m-q" id="m-qn">Quantità</label>
      <div class="passo"><button type="button" data-passo="-1" aria-label="Togli uno">−</button><input id="m-q" type="number" min="0" inputmode="numeric" value="1"><button type="button" data-passo="1" aria-label="Aggiungi uno">+</button></div>
      <label for="m-nota">Nota</label><input id="m-nota" maxlength="300" autocomplete="off" placeholder="Facoltativa">
      <p class="problema" role="alert"></p>
      <div class="azioni"><button type="button" data-chiudi>Annulla</button><button class="pieno" id="m-ok"></button></div></form>`);
    const f = scheda.querySelector('form'), err = f.querySelector('.problema'), op = () => f.tipo?.value || 'Carico';
    // scarico: parte dal lotto letto, altrimenti da quello che scade prima
    let sel = lotti.findIndex(g => c.lotto ? g.lotto === c.lotto && (!c.scadenza || g.scadenza === c.scadenza) : c.scadenza && g.scadenza === c.scadenza);
    const lettoAssente = (c.lotto || c.scadenza) && sel < 0;
    if (sel < 0 && !lettoAssente && lotti.length) sel = 0;

    function aggiorna() {
      const t = op(), s = t === 'Scarico';
      $('#m-campi').hidden = $('#ocr').hidden = s; if (s) fermaScritta(); else if (!c.scadenza && !$('#ocr').innerHTML) invita();
      $('#m-lotti').innerHTML = t === 'Carico' ? '' : lotti.length ? `<label>${s ? 'Da quale lotto' : 'Lotto da contare'}</label><div class="lotti">${lotti.map((g, i) => `<button type="button" class="lotto ${classeScad(g)}" data-lotto="${i}" aria-pressed="${i === sel}">${lottoHtml(g)}</button>`).join('')}</div>` : s ? '<p class="attento">Non ce n’è in magazzino.</p>' : '';
      $('#m-qn').textContent = t === 'Conteggio' ? 'Quante ce ne sono davvero' : 'Quantità';
      const ok = $('#m-ok'); ok.textContent = { Carico: 'Registra carico', Scarico: 'Registra scarico', Conteggio: 'Registra conteggio' }[t]; ok.className = 'pieno ' + t; ok.disabled = s && !lotti.length;
      const scad = s ? lotti[sel]?.scadenza : L.leggiScadenza($('#m-scad').value);
      let a = '';
      if (s && lettoAssente && lotti.length) a = 'Il lotto che hai letto non risulta in magazzino' + (c.lotto ? ' (' + c.lotto + ')' : '') + '. Controlla prima di scegliere.';
      else if (scad && L.giorni(scad, L.oggi()) < 0) a = 'Attenzione: questo lotto è scaduto.';
      else if (s && sel > 0 && lotti[0].scadenza && lotti[0].scadenza < (lotti[sel].scadenza || '9')) a = 'C’è un lotto che scade prima: ' + L.mostraData(lotti[0].scadenza) + '.';
      $('#m-attento').innerHTML = a ? `<p class="attento">${esc(a)}</p>` : '';
      err.textContent = '';
    }
    f.addEventListener('change', e => {
      if (e.target.name === 'tipo' && op() === 'Conteggio' && lotti[sel]) prendiLotto();
      if (e.target.id === 'm-scad') { const v = L.leggiScadenza(e.target.value); if (v) e.target.value = L.mostraData(v); }
      aggiorna();
    });
    function prendiLotto() { $('#m-lotto').value = lotti[sel].lotto; $('#m-scad').value = L.mostraData(lotti[sel].scadenza); $('#m-q').value = lotti[sel].quantita; }
    f.addEventListener('click', e => {
      const l = e.target.closest('[data-lotto]'), b = e.target.closest('[data-passo]');
      if (l) { sel = +l.dataset.lotto; if (op() === 'Conteggio') prendiLotto(); aggiorna(); }
      if (b) $('#m-q').value = Math.max(op() === 'Conteggio' ? 0 : 1, (parseInt($('#m-q').value) || 0) + +b.dataset.passo);
    });
    f.onsubmit = e => {
      e.preventDefault();
      const t = op(), q = Number($('#m-q').value), min = t === 'Conteggio' ? 0 : 1;
      if ($('#m-q').value === '' || !Number.isInteger(q) || q < min || q > 1e6) return void (err.textContent = 'Scrivi una quantità intera, da ' + min + ' in su.');
      let lotto, scadenza;
      if (t === 'Scarico') {
        const g = lotti[sel];
        if (!g) return void (err.textContent = 'Scegli da quale lotto scaricare.');
        if (q > g.quantita) return void (err.textContent = 'In questo lotto ce ne sono ' + g.quantita + '.');
        ({ lotto, scadenza } = g);
      } else {
        lotto = $('#m-lotto').value.trim(); scadenza = L.leggiScadenza($('#m-scad').value);
        if (scadenza === null) return void (err.textContent = 'Scadenza non valida. Scrivi mese e anno, per esempio 06/2027.');
      }
      const m = { id: nuovoId(), data: new Date().toISOString(), tipo: t, codice: p.codice, aic: c.aic || '', lotto, scadenza, seriale: q === 1 && t !== 'Conteggio' && lotto === c.lotto ? c.seriale || '' : '', quantita: q, operatore: conf.operatore, nota: $('#m-nota').value.trim() };
      if (nuovo) m.prodotto = p;
      scheda.close(); accoda('movimento', m);
      avviso(t + ' registrato: ' + q + ' × ' + p.nome);
    };
    aggiorna();
    if (c.scadenza) return;
    function invita() { $('#ocr').innerHTML = '<button type="button">Leggi lotto e scadenza dalla scatola</button>'; $('#ocr button').onclick = avvia; }
    function avvia() { cercaScritta($('#ocr'), r => {
      if (r.lotto && !$('#m-lotto').value) $('#m-lotto').value = r.lotto;
      if (r.scadenza && !$('#m-scad').value) $('#m-scad').value = L.mostraData(r.scadenza);
      aggiorna();
    }, invita); }
    // codice a barre letto dalla fotocamera: cerca subito la scritta stampata
    if (c.daCamera && op() === 'Carico') avvia(); else invita();
  }

  /* ---------- lettura delle scritte stampate ---------- */
  let giroScritta = 0, operaio = null, flussoScritta = null;
  function fermaScritta() { giroScritta++; flussoScritta?.getTracks().forEach(t => t.stop()); flussoScritta = null; const v = $('#ocr video'); if (v) { v.srcObject = null; $('#ocr').innerHTML = ''; } }
  function prepara() {
    const b = new URL('vendor/ocr/', location.href.split('#')[0]).href;
    operaio ||= Tesseract.createWorker('eng', 1, { workerPath: b + 'worker.min.js', corePath: b, langPath: b, workerBlobURL: false }).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '11' }); return w; });
    operaio.catch(() => { operaio = null; });
    return operaio;
  }
  async function cercaScritta(box, trovato, invita) {
    const mio = ++giroScritta;
    box.innerHTML = '<video playsinline muted></video><p role="status">Preparo la lettura…</p><button type="button">Scrivo a mano</button>';
    const v = box.querySelector('video'), p = box.querySelector('p');
    box.querySelector('button').onclick = () => { fermaScritta(); invita(); };
    try {
      let f = flusso;
      if (!f) { f = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); if (mio !== giroScritta) return f.getTracks().forEach(t => t.stop()); flussoScritta = f; }
      v.srcObject = f; await v.play();
      const w = await prepara(); if (mio !== giroScritta) return;
      p.textContent = 'Inquadra la scritta con lotto e scadenza';
      const c = document.createElement('canvas'), voti = {}; let r = { lotto: '', scadenza: '' }, dopo = 0;
      while (mio === giroScritta) {
        const vw = v.videoWidth, k = Math.max(v.clientWidth / vw, v.clientHeight / v.videoHeight) || 1, w1 = Math.min(vw, v.clientWidth / k), h1 = Math.min(v.videoHeight, v.clientHeight / k), z = Math.min(2, 1600 / w1);
        c.width = w1 * z; c.height = h1 * z;
        const x = c.getContext('2d'); x.filter = 'grayscale(1)'; x.drawImage(v, (vw - w1) / 2, (v.videoHeight - h1) / 2, w1, h1, 0, 0, c.width, c.height);
        const { data } = await w.recognize(c); if (mio !== giroScritta) return;
        const l = L.leggiScritta(data.text, new Date().getFullYear());
        for (const q of ['lotto', 'scadenza']) if (l[q] && !r[q]) { const n = q + l[q]; voti[n] = (voti[n] || 0) + 1; if (voti[n] === 2) r[q] = l[q]; } // due letture uguali
        if (r.scadenza && (r.lotto || ++dopo > 4)) {
          segnala(); trovato(r); fermaScritta();
          box.innerHTML = `<p class="attento">Letto dalla scatola: ${r.lotto ? '' : 'manca il lotto. '}controlla che sia giusto prima di registrare.</p>`;
          return;
        }
        await new Promise(s => setTimeout(s, 150));
      }
    } catch {
      if (mio !== giroScritta) return;
      fermaScritta(); invita(); box.insertAdjacentHTML('afterbegin', '<p>Non riesco a leggere la scritta. Scrivila a mano o riprova.</p>');
    }
  }

  function schedaProdotto(p) {
    const d = dati(), lotti = L.ordina(d.giacenze.filter(g => g.codice === p.codice));
    apri(`<div class="corpo"><h2>${esc(p.nome)}</h2><p class="info">${esc([p.codice, p.altri].filter(Boolean).join(', '))}${p.posizione ? ', ' + esc(p.posizione) : ''}</p>
      <div class="lotti">${lotti.map(g => `<div class="lotto ${classeScad(g)}">${lottoHtml(g)}</div>`).join('') || '<p>Nessuna confezione in magazzino.</p>'}</div>
      <div class="azioni"><button type="button" class="pieno Carico" data-op="Carico">Carico</button><button type="button" class="pieno Scarico" data-op="Scarico">Scarico</button></div>
      <div class="azioni"><button type="button" id="p-modifica">Modifica dati</button><button type="button" data-chiudi>Chiudi</button></div></div>`);
    scheda.querySelectorAll('[data-op]').forEach(b => b.onclick = () => schedaMovimento(p, {}, false, b.dataset.op));
    $('#p-modifica').onclick = () => {
      apri(`<form><h2>Modifica dati</h2><p class="info">Codice ${esc(p.codice)}</p>${campiProdotto(p)}
        <label for="p-altri">Altri codici dello stesso prodotto</label><input id="p-altri" autocomplete="off" value="${esc(p.altri)}"><p class="nota">Separali con uno spazio.</p>
        <div class="azioni"><button type="button" data-chiudi>Annulla</button><button class="pieno">Salva</button></div></form>`);
      scheda.querySelector('form').onsubmit = e => { e.preventDefault(); const n = leggiProdotto(p.codice, L.elenco($('#p-altri').value).join(' ')); if (!n.nome) return; scheda.close(); accoda('prodotto', n); avviso('Dati salvati'); };
    };
  }

  /* ---------- fotocamera ---------- */
  const video = $('#video'), tela = document.createElement('canvas');
  let flusso = null, lettore = null, pausa = false, ultimo = '', bloccato = { v: '', t: 0 }, suono = null, giro = 0;
  BarcodeDetectionAPI.prepareZXingModule({ overrides: { locateFile: f => 'vendor/' + f } });

  async function accendi() {
    const mio = ++giro;
    const testo = $('#spenta-testo'), b = $('#accendi');
    testo.className = ''; b.disabled = true;
    try { suono ||= new AudioContext(); suono.resume(); } catch { /* niente suono */ }
    try {
      if (!navigator.mediaDevices) throw { name: 'NonSicuro' };
      const f = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (mio !== giro || vista !== 'scansiona') return f.getTracks().forEach(t => t.stop());
      flusso = f; video.srcObject = f; await video.play();
      const tr = f.getVideoTracks()[0], cap = tr.getCapabilities?.() || {};
      if (cap.focusMode?.includes('continuous')) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      $('#torcia').hidden = !cap.torch; $('#torcia').setAttribute('aria-pressed', 'false');
      lettore ||= new BarcodeDetectionAPI.BarcodeDetector({ formats: ['data_matrix', 'code_32', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
      $('#spenta').hidden = true; ultimo = ''; cicla(mio);
    } catch (e) {
      spegni();
      testo.className = 'errore';
      testo.textContent = { NotAllowedError: 'La fotocamera è bloccata. Dai il permesso a questo sito nelle impostazioni del browser, poi riprova.', NotFoundError: 'Non trovo nessuna fotocamera. Puoi scrivere il codice qui sotto.', NotReadableError: 'La fotocamera è usata da un’altra app. Chiudila e riprova.', NonSicuro: 'La fotocamera funziona solo se il sito è aperto con https.' }[e.name] || 'La fotocamera non si è aperta. Riprova o scrivi il codice qui sotto.';
    } finally { b.disabled = false; }
  }
  function spegni() {
    giro++; flusso?.getTracks().forEach(t => t.stop()); flusso = null; video.srcObject = null;
    $('#spenta').hidden = false; $('#torcia').hidden = true;
  }
  async function cicla(mio) {
    let guasti = 0;
    while (mio === giro) {
      if (!pausa && video.videoWidth) {
        try {
          // legge solo la parte di immagine che si vede a schermo
          const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(video.clientWidth / vw, video.clientHeight / vh) || 1;
          const w = Math.min(vw, video.clientWidth / k), h = Math.min(vh, video.clientHeight / k);
          tela.width = w; tela.height = h;
          tela.getContext('2d', { willReadFrequently: true }).drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, w, h);
          const r = await lettore.detect(tela);
          guasti = 0;
          if (mio !== giro) return;
          if (r.length && !pausa) {
            // il DataMatrix ha più informazioni: se c'è, vince lui; poi il codice più vicino al centro
            const d = x => Math.hypot(x.boundingBox.x + x.boundingBox.width / 2 - w / 2, x.boundingBox.y + x.boundingBox.height / 2 - h / 2);
            const x = r.slice().sort((a, b) => (b.format === 'data_matrix') - (a.format === 'data_matrix') || d(a) - d(b))[0];
            // appena registrato e ancora davanti alla fotocamera: aspetta che esca dall'inquadratura
            if (x.rawValue === bloccato.v && Date.now() - bloccato.t < 1500) { bloccato.t = Date.now(); await new Promise(r => setTimeout(r, 90)); continue; }
            if (x.rawValue === ultimo) { bloccato.v = ultimo; segnala(); codiceLetto(x.rawValue, true); } // due letture uguali = lettura sicura
            ultimo = x.rawValue;
          }
        } catch {
          if (++guasti > 10) { spegni(); $('#spenta-testo').className = 'errore'; $('#spenta-testo').textContent = 'Il lettore non si è caricato. Controlla la rete e riprova.'; return; }
        }
      }
      await new Promise(r => setTimeout(r, 90));
    }
  }
  function segnala() {
    $('#camera').classList.add('letto'); setTimeout(() => $('#camera').classList.remove('letto'), 400);
    navigator.vibrate?.(60);
    try { const o = suono.createOscillator(), g = suono.createGain(); o.frequency.value = 1250; g.gain.value = .12; o.connect(g).connect(suono.destination); o.start(); o.stop(suono.currentTime + .09); } catch { /* niente suono */ }
  }

  /* ---------- impostazioni ---------- */
  function riempiImposta() {
    $('#i-url').value = conf.url; $('#i-chiave').value = conf.chiave; $('#i-operatore').value = conf.operatore; $('#i-giorni').value = conf.giorni;
    $('#condividi').hidden = $('#condividi-nota').hidden = !conf.url; $('#i-esito').textContent = '';
  }
  const urlValido = u => /^https:\/\/script\.google\.com\/(a\/)?macros\/.+\/exec$/.test(u) || /^http:\/\/localhost[:/]/.test(u);
  $('#f-imposta').onsubmit = async e => {
    e.preventDefault();
    const n = { ...conf, url: $('#i-url').value.trim(), chiave: $('#i-chiave').value.trim(), operatore: $('#i-operatore').value.trim(), giorni: Math.max(1, parseInt($('#i-giorni').value) || 90) };
    const esito = $('#i-esito');
    if (!urlValido(n.url)) return void (esito.textContent = 'L’indirizzo deve iniziare con https://script.google.com e finire con /exec.');
    if (coda.length && conf.url && n.url !== conf.url) return void (esito.textContent = 'Ci sono movimenti non ancora inviati al foglio attuale. Inviali o eliminali prima di cambiare foglio.');
    esito.textContent = 'Provo il collegamento…';
    try {
      const r = await chiama('stato', undefined, n);
      if (!r.ok) return void (esito.textContent = r.errore + '.');
      conf = n; salva('conf', conf); prendi(r); errColl = ''; riempiImposta(); disegna(); esito.textContent = 'Collegato. Puoi scansionare.'; sincronizza();
    } catch { esito.textContent = 'Il foglio non risponde. Controlla che l’app web sia pubblicata con accesso «Chiunque».'; }
  };
  $('#condividi').onclick = async () => {
    const link = location.href.split('#')[0] + '#collega=' + encodeURIComponent(JSON.stringify([conf.url, conf.chiave]));
    try { await navigator.clipboard.writeText(link); avviso('Link copiato'); } catch { prompt('Copia questo link', link); }
  };
  function daLink() {
    const m = location.hash.match(/^#collega=(.+)/); if (!m) return false;
    history.replaceState(null, '', location.pathname);
    try {
      const [url, chiave] = JSON.parse(decodeURIComponent(m[1]));
      if (!urlValido(url)) return false;
      mostra('impostazioni'); $('#i-url').value = url; $('#i-chiave').value = chiave;
      $('#i-esito').textContent = 'Scrivi il tuo nome e premi «Salva e collega».'; return true;
    } catch { return false; }
  }

  /* ---------- eventi ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-vista],[data-filtro],[data-prodotto],[data-riprova],[data-elimina]'); if (!t) return;
    const d = t.dataset;
    if (d.vista) mostra(d.vista);
    if (d.filtro) { filtro = d.filtro; disegna(); }
    if (d.prodotto) { const p = dati().prodotti.find(x => x.codice === d.prodotto); if (p) schedaProdotto(p); }
    if (d.riprova) { delete coda[+d.riprova].errore; salva('coda', coda); sincronizza(); }
    if (d.elimina) { coda.splice(+d.elimina, 1); salva('coda', coda); disegna(); }
  });
  document.querySelectorAll('[name=modo]').forEach(r => { r.checked = r.value === conf.modo; r.onchange = () => { conf.modo = r.value; salva('conf', conf); }; });
  $('#cerca').oninput = disegnaProdotti;
  $('#f-manuale').onsubmit = e => { e.preventDefault(); const i = $('#manuale'); codiceLetto(i.value, false); i.value = ''; i.blur(); };
  $('#accendi').onclick = accendi;
  $('#torcia').onclick = e => { const su = e.target.getAttribute('aria-pressed') !== 'true'; flusso?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: su }] }).then(() => e.target.setAttribute('aria-pressed', su)).catch(() => {}); };
  $('#sync').onclick = () => !conf.url ? mostra('impostazioni') : coda.some(o => o.errore) ? mostra('movimenti') : sincronizza();
  addEventListener('online', sincronizza);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { spegni(); fermaScritta(); } else sincronizza(); });

  if (!daLink()) mostra(conf.url ? 'scansiona' : 'impostazioni');
  sincronizza();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
