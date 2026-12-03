/* Verbale di prelievo e accettazione campioni — app da tablet, funziona senza rete.
 * I verbali restano nel tablet (IndexedDB). Alla chiusura il verbale firmato si blocca,
 * riceve un'impronta SHA-256 e si esporta come PDF (copia per il cliente e per l'archivio)
 * più un file JSON con i dati, che Claude legge per registrare i campioni in Elaboranet.
 */
'use strict';

const SCHEMA = 'verbale-campo/1';

/* ---------- Impostazioni predefinite (si cambiano dalla schermata Impostazioni) ---------- */
const IMPOSTAZIONI_BASE = {
  laboratorio: { nome: 'Laboratorio (da impostare)', indirizzo: '', telefono: '', email: '', accreditamento: '' },
  sigla: 'A',                      // sigla del tablet nel numero del verbale: 001/A/26
  progressivi: {},                 // { "26": 3 }
  tecnici: ['Tecnico 1'],
  matrici: ['Acqua di scarico', 'Acqua sotterranea', 'Acqua superficiale', 'Acqua destinata al consumo umano',
    'Acqua di piscina', 'Terreno', 'Rifiuto solido', 'Rifiuto liquido', 'Fango', 'Aggregato riciclato',
    'Emissione in atmosfera', 'Tampone di superficie', 'Alimento'],
  metodi: ['APAT CNR IRSA 1030 Man 29 2003', 'UNI EN ISO 5667-1', 'UNI EN ISO 5667-3', 'UNI EN ISO 19458',
    'UNI 10802', 'UNI EN 14899', 'UNI EN 15259', 'UNI EN 13284-1', 'UNI EN ISO 18593', 'Campione consegnato dal cliente'],
  aspetti: ['Limpido', 'Torbido', 'Colorato', 'Con sedimento', 'Solido incoerente', 'Solido compatto', 'Fangoso', 'Pastoso', 'Liquido oleoso'],
  materiali: ['PE', 'PP', 'Vetro', 'Vetro scuro', 'Vetro sterile', 'PE sterile', 'Busta sterile', 'Vial', 'Fiala/filtro'],
  chiusure: ['Tappo a vite', 'Tappo con sottotappo in PTFE', 'Tappo a tenuta', 'Sigillo', 'Busta sigillata'],
  stabilizzazioni: ['Nessuna', 'HNO3', 'H2SO4', 'HCl', 'NaOH', 'Tiosolfato di sodio', 'Acetato di zinco', 'Refrigerazione 1-5 °C', 'Congelamento'],
  conservazioni: ['Refrigerato 1-5 °C', 'Temperatura ambiente', 'Al buio, refrigerato', 'Congelato ≤ -18 °C'],
  motivi_riserva: ['Contenitore non idoneo', 'Quantità insufficiente', 'Temperatura di trasporto non conforme',
    'Tempo tra prelievo e accettazione oltre il limite', 'Campione non stabilizzato', 'Etichettatura incompleta', 'Altro (vedi note)'],
};

/* ---------- Utilità ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const ora = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const p2 = n => String(n).padStart(2, '0');
const dataIt = s => s ? s.split('-').reverse().join('/') : '';
const adesso = () => new Date().toISOString();
const dataOraIt = iso => { if (!iso) return ''; const d = new Date(iso); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function avviso(testo, ms = 3500) {
  const el = $('#avviso'); el.textContent = testo; el.hidden = false;
  clearTimeout(avviso.t); avviso.t = setTimeout(() => { el.hidden = true; }, ms);
}

function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
function setPath(obj, path, val) {
  const k = path.split('.'); let o = obj;
  for (let i = 0; i < k.length - 1; i++) { if (o[k[i]] == null) o[k[i]] = /^\d+$/.test(k[i + 1]) ? [] : {}; o = o[k[i]]; }
  o[k[k.length - 1]] = val;
}
/* JSON con le chiavi in ordine: serve a calcolare un'impronta stabile. */
function jsonStabile(v) {
  if (Array.isArray(v)) return '[' + v.map(jsonStabile).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined)
    .map(k => JSON.stringify(k) + ':' + jsonStabile(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

/* SHA-256 in JavaScript puro: crypto.subtle non c'è quando la pagina si apre da file. */
function sha256(testo) {
  const bytes = new TextEncoder().encode(testo);
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const l = bytes.length, nBlocchi = ((l + 9 + 63) >> 6);
  const m = new Uint8Array(nBlocchi * 64); m.set(bytes); m[l] = 0x80;
  const bit = l * 8; const dv = new DataView(m.buffer);
  dv.setUint32(m.length - 4, bit >>> 0); dv.setUint32(m.length - 8, Math.floor(bit / 2 ** 32));
  const W = new Uint32Array(64); const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let b = 0; b < nBlocchi; b++) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(b * 64 + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(W[i - 15], 7) ^ r(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = r(W[i - 2], 17) ^ r(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + bb) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

/* ---------- Archivio locale (IndexedDB) ---------- */
const DB = {
  apri() {
    if (this._p) return this._p;
    this._p = new Promise((ok, ko) => {
      const rq = indexedDB.open('verbale-campo', 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('verbali', { keyPath: 'id' }); rq.result.createObjectStore('config'); };
      rq.onsuccess = () => ok(rq.result); rq.onerror = () => ko(rq.error);
    });
    return this._p;
  },
  async op(store, modo, fn) {
    const db = await this.apri();
    return new Promise((ok, ko) => {
      const tx = db.transaction(store, modo); const rq = fn(tx.objectStore(store));
      tx.oncomplete = () => ok(rq && rq.result); tx.onerror = () => ko(tx.error);
    });
  },
  tutti() { return this.op('verbali', 'readonly', s => s.getAll()); },
  salva(v) { return this.op('verbali', 'readwrite', s => s.put(v)); },
  leggiConfig() { return this.op('config', 'readonly', s => s.get('impostazioni')); },
  salvaConfig(c) { return this.op('config', 'readwrite', s => s.put(c, 'impostazioni')); },
};

/* ---------- Stato dell'applicazione ---------- */
let CFG = null;        // impostazioni
let VERBALI = [];      // tutti i verbali
let corrente = null;   // verbale aperto
let linguetta = 'generali';
let salvataggio = null;

function nuovoContenitore(n) { return { n, materiale: '', chiusura: '', volume: '', stabilizzazione: '', conservazione: '' }; }
function nuovoCampione(n, v) {
  return {
    n, denominazione: '', matrice: '', punto_prelievo: '', data_prelievo: v?.sopralluogo?.data || oggi(), ora_prelievo: ora(),
    modalita_campionamento: '', tipo_campione: 'istantaneo', lotto: '', aspetto: '', quantita: '', um_quantita: 'L',
    temperatura_campione: '', coordinate: '', analisi_richieste: '', misure_campo: [],
    contenitori: [nuovoContenitore(1)],
    sicurezza: { infiammabile: false, corrosivo: false, tossico: false, patogeni: false, contatto: false, note: '' },
    controcampione: false, note: '',
  };
}

function nuovoVerbale() {
  const aa = String(new Date().getFullYear()).slice(2);
  const prog = (CFG.progressivi[aa] || 0) + 1;
  CFG.progressivi[aa] = prog; DB.salvaConfig(CFG);
  const v = {
    schema: SCHEMA, id: uid(), numero: `${String(prog).padStart(3, '0')}/${CFG.sigla}/${aa}`,
    stato: 'bozza', creato: adesso(), modificato: adesso(),
    tipo: 'prelievo',
    laboratorio: { ...CFG.laboratorio },
    cliente: { ragione_sociale: '', partita_iva: '', indirizzo: '', stabilimento: '', referente: '', telefono: '', email_rdp: '', rif_ordine: '' },
    sopralluogo: { data: oggi(), ora_inizio: ora(), ora_fine: '', luogo: '', comune: '', tecnico: CFG.tecnici[0] || '', altri_operatori: '',
      piano_campionamento: '', scopo: '', condizioni_ambientali: '', temperatura_aria: '' },
    campioni: [],
    accettazione: { trasporto: 'Contenitore refrigerato', temperatura_trasporto: '', data_consegna_lab: '', esito: 'accettato', motivi_riserva: [], note: '' },
    dichiarazioni: { presente_al_prelievo: true, controcampione_consegnato: false, osservazioni_cliente: '', privacy: false },
    firme: { tecnico: null, cliente: null },
    chiusura: null, esportazioni: [], annullamento: null,
  };
  v.campioni.push(nuovoCampione(1, v));
  return v;
}

/* Contenuto che le firme sottoscrivono: tutto tranne firme, stato e storia delle esportazioni. */
function contenuto(v) {
  const { firme, stato, chiusura, esportazioni, annullamento, modificato, ...resto } = v;
  return resto;
}
const impronta = v => sha256(jsonStabile(contenuto(v)));
const bloccato = v => v.stato !== 'bozza';

/* ---------- Controlli prima delle firme ---------- */
function controlli(v) {
  const e = [];
  if (!v.cliente.ragione_sociale.trim()) e.push('Cliente: manca la ragione sociale.');
  if (!v.sopralluogo.data) e.push('Sopralluogo: manca la data.');
  if (!v.sopralluogo.tecnico.trim()) e.push('Sopralluogo: manca il tecnico.');
  if (!v.sopralluogo.luogo.trim()) e.push('Sopralluogo: manca il luogo di prelievo.');
  if (!v.campioni.length) e.push('Serve almeno un campione.');
  v.campioni.forEach(c => {
    const t = `Campione ${c.n}`;
    if (!c.denominazione.trim()) e.push(`${t}: manca la denominazione.`);
    if (!c.matrice.trim()) e.push(`${t}: manca la matrice.`);
    if (!c.punto_prelievo.trim()) e.push(`${t}: manca il punto di prelievo.`);
    if (!c.data_prelievo) e.push(`${t}: manca la data di prelievo.`);
    if (v.tipo === 'prelievo' && !c.modalita_campionamento.trim()) e.push(`${t}: manca la modalità di campionamento.`);
    if (!c.contenitori.length) e.push(`${t}: indicare almeno un contenitore.`);
    c.contenitori.forEach(k => { if (!k.materiale) e.push(`${t}, contenitore ${k.n}: manca il materiale.`); });
    c.misure_campo.forEach((m, i) => { if (m.parametro && m.valore === '') e.push(`${t}, misura in campo ${i + 1}: manca il valore.`); });
  });
  const a = v.accettazione;
  if (a.esito !== 'accettato' && !a.motivi_riserva.length && !a.note.trim()) e.push('Accettazione: indicare il motivo della riserva o del rifiuto.');
  if (!v.dichiarazioni.privacy) e.push('Dichiarazioni: manca la presa visione dell\'informativa privacy.');
  return e;
}

/* ---------- Componenti di modulo ---------- */
function attrs(k, v, extra = '') { return `data-k="${k}" ${bloccato(corrente) ? 'disabled' : ''} ${extra}`; }
function campo(etichetta, k, { tipo = 'text', lista = null, obbl = false, classe = '', ph = '', step = '' } = {}) {
  const val = getPath(corrente, k) ?? '';
  const dl = lista ? `list="dl-${lista}"` : '';
  return `<label class="campo ${obbl ? 'obbl' : ''} ${classe}"><span>${etichetta}</span>
    <input type="${tipo}" value="${esc(val)}" ${dl} ${step ? `step="${step}" inputmode="decimal"` : ''} placeholder="${esc(ph)}" ${attrs(k)}></label>`;
}
function area(etichetta, k, { classe = 'intera', ph = '' } = {}) {
  return `<label class="campo ${classe}"><span>${etichetta}</span><textarea placeholder="${esc(ph)}" ${attrs(k)}>${esc(getPath(corrente, k) ?? '')}</textarea></label>`;
}
function scelta(etichetta, k, opzioni, { obbl = false, classe = '' } = {}) {
  const val = getPath(corrente, k) ?? '';
  const o = opzioni.map(x => Array.isArray(x) ? x : [x, x]).map(([v, t]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(t)}</option>`).join('');
  return `<label class="campo ${obbl ? 'obbl' : ''} ${classe}"><span>${etichetta}</span><select ${attrs(k)}>${o}</select></label>`;
}
function spunta(etichetta, k) {
  return `<label class="spunta"><input type="checkbox" ${getPath(corrente, k) ? 'checked' : ''} ${attrs(k)}> ${etichetta}</label>`;
}
function datalist() {
  const clienti = [...new Set(VERBALI.map(v => v.cliente.ragione_sociale).filter(Boolean))];
  const punti = [...new Set(VERBALI.flatMap(v => v.campioni.map(c => c.punto_prelievo)).filter(Boolean))];
  const liste = { tecnici: CFG.tecnici, matrici: CFG.matrici, metodi: CFG.metodi, aspetti: CFG.aspetti, materiali: CFG.materiali,
    chiusure: CFG.chiusure, stabilizzazioni: CFG.stabilizzazioni, conservazioni: CFG.conservazioni, clienti, punti,
    um: ['L', 'mL', 'kg', 'g', 'm³', 'Nm³'], parametri: ['pH', 'Temperatura', 'Conducibilità elettrica', 'Ossigeno disciolto', 'Potenziale redox', 'Cloro libero', 'Cloro totale', 'Torbidità'] };
  return Object.entries(liste).map(([n, l]) => `<datalist id="dl-${n}">${l.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`).join('');
}

/* ---------- Schermata: elenco dei verbali ---------- */
function vistaElenco() {
  corrente = null;
  $('#titolo').textContent = CFG.laboratorio.nome + ' — Verbali di campo';
  const ord = [...VERBALI].sort((a, b) => b.creato.localeCompare(a.creato));
  const etich = { bozza: 'Bozza', firmato: 'Firmato', esportato: 'Esportato', annullato: 'Annullato' };
  $('#app').innerHTML = `
    <div class="azioni"><button id="nuovo">+ Nuovo verbale</button><span class="spazio"></span>
      <button class="ghost" id="imp">Impostazioni</button></div>
    ${ord.length ? '' : '<p class="nota">Nessun verbale. Tocca «Nuovo verbale» per iniziare.</p>'}
    <div class="elenco">${ord.map(v => `
      <div class="scheda" data-id="${v.id}">
        <div class="num">${esc(v.numero)}</div>
        <div class="det"><div>${esc(v.cliente.ragione_sociale || '(cliente da indicare)')}</div>
          <div class="tenue">${dataIt(v.sopralluogo.data)} · ${esc(v.sopralluogo.luogo || '')} · ${v.campioni.length} campion${v.campioni.length === 1 ? 'e' : 'i'} · ${esc(v.sopralluogo.tecnico)}</div></div>
        <span class="stato ${v.stato}">${etich[v.stato]}</span>
      </div>`).join('')}</div>`;
  $('#nuovo').onclick = async () => { const v = nuovoVerbale(); VERBALI.push(v); await DB.salva(v); apri(v.id, 'generali'); };
  $('#imp').onclick = vistaImpostazioni;
  $$('.scheda').forEach(s => s.onclick = () => apri(s.dataset.id));
}

/* ---------- Schermata: verbale ---------- */
const LINGUETTE = [
  ['generali', 'Cliente e sopralluogo'], ['campioni', 'Campioni'], ['accettazione', 'Accettazione'],
  ['firme', 'Firme'], ['chiusura', 'Chiusura e invio'],
];

function apri(id, ling) {
  corrente = VERBALI.find(v => v.id === id);
  linguetta = ling || (corrente.stato === 'bozza' ? 'generali' : 'chiusura');
  vistaVerbale();
}

function vistaVerbale() {
  const v = corrente;
  $('#titolo').textContent = `Verbale n. ${v.numero}`;
  const err = controlli(v);
  const segno = id => {
    if (id === 'firme') return v.firme.tecnico && v.firme.cliente ? '✓' : '';
    if (id === 'chiusura') return bloccato(v) ? '✓' : '';
    return '';
  };
  const corpo = { generali: pannelloGenerali, campioni: pannelloCampioni, accettazione: pannelloAccettazione, firme: pannelloFirme, chiusura: pannelloChiusura }[linguetta]();
  const i = LINGUETTE.findIndex(l => l[0] === linguetta);
  $('#app').innerHTML = `${datalist()}
    ${v.stato === 'annullato' ? `<div class="errori"><b>Verbale annullato</b> il ${dataOraIt(v.annullamento.data)}: ${esc(v.annullamento.motivo)}</div>` : ''}
    ${bloccato(v) && v.stato !== 'annullato' ? `<div class="ok">Verbale chiuso e firmato il ${dataOraIt(v.chiusura.data)}: i dati non si possono più modificare.</div>` : ''}
    <nav class="linguette">${LINGUETTE.map(([id, t]) => `<button data-l="${id}" class="${id === linguetta ? 'attiva' : ''}"><span class="segno">${segno(id)}</span>${t}</button>`).join('')}</nav>
    ${corpo}
    <div class="barra-passi"><div>
      <button class="ghost" id="prec" ${i === 0 ? 'disabled' : ''}>‹ Indietro</button><span class="spazio"></span>
      ${linguetta === 'firme' || linguetta === 'chiusura' || bloccato(v) ? '' : `<span class="nota">${err.length ? `${err.length} dati mancanti` : 'Dati completi'}</span>`}
      <button id="succ" ${i === LINGUETTE.length - 1 ? 'disabled' : ''}>Avanti ›</button></div></div>`;
  $$('.linguette button').forEach(b => b.onclick = () => { linguetta = b.dataset.l; vistaVerbale(); scrollTo(0, 0); });
  $('#prec').onclick = () => { linguetta = LINGUETTE[i - 1][0]; vistaVerbale(); scrollTo(0, 0); };
  $('#succ').onclick = () => { linguetta = LINGUETTE[i + 1][0]; vistaVerbale(); scrollTo(0, 0); };
  collegaCampi();
  ({ campioni: collegaCampioni, firme: collegaFirme, chiusura: collegaChiusura, generali: collegaGenerali, accettazione: collegaAccettazione })[linguetta]();
}

function collegaCampi() {
  $$('[data-k]', $('#app')).forEach(el => {
    const ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let val = el.type === 'checkbox' ? el.checked : el.value;
      setPath(corrente, el.dataset.k, val);
      modificato();
    });
  });
}
function modificato() {
  corrente.modificato = adesso();
  clearTimeout(salvataggio); salvataggio = setTimeout(() => DB.salva(corrente), 400);
}

function pannelloGenerali() {
  return `
  <fieldset><legend>Tipo di verbale</legend>
    ${scelta('Il campione', 'tipo', [['prelievo', 'è prelevato dal tecnico del laboratorio (verbale di prelievo)'], ['consegna', 'è consegnato dal cliente (verbale di accettazione)']], { classe: 'intera' })}
  </fieldset>
  <fieldset><legend>Cliente</legend><div class="griglia">
    ${campo('Ragione sociale', 'cliente.ragione_sociale', { obbl: true, lista: 'clienti', classe: 'intera' })}
    ${campo('Partita IVA / Codice fiscale', 'cliente.partita_iva')}
    ${campo('Indirizzo sede', 'cliente.indirizzo')}
    ${campo('Stabilimento / sito', 'cliente.stabilimento')}
    ${campo('Referente', 'cliente.referente')}
    ${campo('Telefono', 'cliente.telefono', { tipo: 'tel' })}
    ${campo('Email per l\'invio del RdP', 'cliente.email_rdp', { tipo: 'email' })}
    ${campo('Rif. ordine / preventivo', 'cliente.rif_ordine', { classe: 'intera' })}
  </div></fieldset>
  <fieldset><legend>Sopralluogo</legend><div class="griglia tre">
    ${campo('Data', 'sopralluogo.data', { tipo: 'date', obbl: true })}
    ${campo('Ora di inizio', 'sopralluogo.ora_inizio', { tipo: 'time' })}
    ${campo('Ora di fine', 'sopralluogo.ora_fine', { tipo: 'time' })}
    ${campo('Luogo di prelievo (indirizzo / località)', 'sopralluogo.luogo', { obbl: true, classe: 'intera' })}
    ${campo('Comune', 'sopralluogo.comune')}
    ${campo('Tecnico campionatore', 'sopralluogo.tecnico', { obbl: true, lista: 'tecnici' })}
    ${campo('Altri operatori presenti', 'sopralluogo.altri_operatori')}
    ${campo('Piano di campionamento', 'sopralluogo.piano_campionamento', { ph: 'rif. piano / autorizzazione' })}
    ${campo('Condizioni ambientali / meteo', 'sopralluogo.condizioni_ambientali', { ph: 'sereno, vento debole…' })}
    ${campo('Temperatura dell\'aria (°C)', 'sopralluogo.temperatura_aria', { tipo: 'number', step: '0.1' })}
    ${area('Scopo del campionamento', 'sopralluogo.scopo', { ph: 'autocontrollo AUA, caratterizzazione rifiuto ai fini dello smaltimento…' })}
  </div></fieldset>`;
}
function collegaGenerali() {
  /* Scegliendo un cliente già usato si ricopiano i suoi dati dall'ultimo verbale. */
  const rs = $('[data-k="cliente.ragione_sociale"]');
  if (!rs) return;
  rs.addEventListener('change', () => {
    const prec = [...VERBALI].filter(v => v !== corrente && v.cliente.ragione_sociale === rs.value).sort((a, b) => b.creato.localeCompare(a.creato))[0];
    if (!prec) return;
    const c = corrente.cliente;
    for (const k of Object.keys(prec.cliente)) if (!c[k]) c[k] = prec.cliente[k];
    if (!corrente.sopralluogo.luogo) corrente.sopralluogo.luogo = prec.sopralluogo.luogo;
    if (!corrente.sopralluogo.comune) corrente.sopralluogo.comune = prec.sopralluogo.comune;
    modificato(); vistaVerbale(); avviso('Dati del cliente ripresi dal verbale ' + prec.numero);
  });
}

function pannelloCampioni() {
  const v = corrente, b = bloccato(v);
  const opt = (lista, val) => ['', ...lista].map(x => `<option ${x === val ? 'selected' : ''}>${esc(x)}</option>`).join('');
  return v.campioni.map((c, i) => {
    const k = `campioni.${i}`;
    return `<fieldset class="campione"><legend>Campione ${c.n}</legend><div class="griglia tre">
      ${campo('Denominazione del campione', `${k}.denominazione`, { obbl: true, classe: 'intera', ph: 'es. Scarico finale S1 – depuratore' })}
      ${campo('Matrice', `${k}.matrice`, { obbl: true, lista: 'matrici' })}
      ${campo('Punto di prelievo', `${k}.punto_prelievo`, { obbl: true, lista: 'punti', ph: 'es. pozzetto S1' })}
      ${campo('Modalità di campionamento (metodo)', `${k}.modalita_campionamento`, { obbl: v.tipo === 'prelievo', lista: 'metodi' })}
      ${campo('Data di prelievo', `${k}.data_prelievo`, { tipo: 'date', obbl: true })}
      ${campo('Ora di prelievo', `${k}.ora_prelievo`, { tipo: 'time' })}
      ${scelta('Tipo di campione', `${k}.tipo_campione`, [['istantaneo', 'Istantaneo'], ['composito', 'Composito / medio'], ['medio_3h', 'Medio 3 ore'], ['medio_24h', 'Medio 24 ore'], ['incrementi', 'Per incrementi']])}
      ${campo('Lotto', `${k}.lotto`)}
      ${campo('Aspetto', `${k}.aspetto`, { lista: 'aspetti' })}
      ${campo('Temperatura del campione (°C)', `${k}.temperatura_campione`, { tipo: 'number', step: '0.1' })}
      ${campo('Quantità prelevata', `${k}.quantita`, { tipo: 'number', step: 'any' })}
      ${campo('Unità di misura', `${k}.um_quantita`, { lista: 'um' })}
      <label class="campo intera"><span>Coordinate (WGS84)</span><div class="azioni" style="margin:0">
        <input style="flex:1" value="${esc(c.coordinate)}" ${attrs(`${k}.coordinate`)} placeholder="lat, lon">
        <button class="ghost piccolo" data-gps="${i}" ${b ? 'disabled' : ''}>Rileva posizione</button></div></label>
      ${area('Analisi richieste', `${k}.analisi_richieste`, { ph: 'pacchetto / parametri, es. Tab. 3 All. 5 D.Lgs 152/06 – scarico in acque superficiali' })}
    </div>

    <h4>Contenitori</h4>
    <table class="righe"><thead><tr><th>N°</th><th>Materiale *</th><th>Chiusura</th><th>Volume</th><th>Stabilizzazione</th><th>Conservazione</th><th></th></tr></thead><tbody>
    ${c.contenitori.map((t, j) => `<tr><td style="width:3em"><input value="${esc(t.n)}" ${attrs(`${k}.contenitori.${j}.n`)}></td>
      <td><select ${attrs(`${k}.contenitori.${j}.materiale`)}>${opt(CFG.materiali, t.materiale)}</select></td>
      <td><select ${attrs(`${k}.contenitori.${j}.chiusura`)}>${opt(CFG.chiusure, t.chiusura)}</select></td>
      <td style="width:7em"><input value="${esc(t.volume)}" placeholder="1 L" ${attrs(`${k}.contenitori.${j}.volume`)}></td>
      <td><select ${attrs(`${k}.contenitori.${j}.stabilizzazione`)}>${opt(CFG.stabilizzazioni, t.stabilizzazione)}</select></td>
      <td><select ${attrs(`${k}.contenitori.${j}.conservazione`)}>${opt(CFG.conservazioni, t.conservazione)}</select></td>
      <td><button class="pericolo piccolo" data-del-cont="${i}.${j}" ${b ? 'disabled' : ''} aria-label="Togli contenitore">✕</button></td></tr>`).join('')}
    </tbody></table>
    <div class="azioni"><button class="ghost piccolo" data-add-cont="${i}" ${b ? 'disabled' : ''}>+ Contenitore</button></div>

    <h4>Misure in campo</h4>
    ${c.misure_campo.length ? `<table class="righe"><thead><tr><th>Parametro</th><th>Valore</th><th>U.M.</th><th>Strumento (codice)</th><th></th></tr></thead><tbody>
    ${c.misure_campo.map((m, j) => `<tr>
      <td><input value="${esc(m.parametro)}" list="dl-parametri" ${attrs(`${k}.misure_campo.${j}.parametro`)}></td>
      <td style="width:8em"><input value="${esc(m.valore)}" inputmode="decimal" ${attrs(`${k}.misure_campo.${j}.valore`)}></td>
      <td style="width:8em"><input value="${esc(m.um)}" ${attrs(`${k}.misure_campo.${j}.um`)}></td>
      <td><input value="${esc(m.strumento)}" ${attrs(`${k}.misure_campo.${j}.strumento`)}></td>
      <td><button class="pericolo piccolo" data-del-mis="${i}.${j}" ${b ? 'disabled' : ''} aria-label="Togli misura">✕</button></td></tr>`).join('')}
    </tbody></table>` : '<p class="nota">Nessuna misura in campo.</p>'}
    <div class="azioni"><button class="ghost piccolo" data-add-mis="${i}" ${b ? 'disabled' : ''}>+ Misura in campo</button></div>

    <h4>Sicurezza</h4>
    <div class="spunte">${spunta('Infiammabile', `${k}.sicurezza.infiammabile`)}${spunta('Irritante o corrosivo', `${k}.sicurezza.corrosivo`)}
      ${spunta('Nocivo o tossico', `${k}.sicurezza.tossico`)}${spunta('Presenza di agenti patogeni', `${k}.sicurezza.patogeni`)}
      ${spunta('Pericoloso per contatto', `${k}.sicurezza.contatto`)}</div>
    <div class="griglia" style="margin-top:8px">
      ${campo('Note di sicurezza', `${k}.sicurezza.note`, { classe: 'intera' })}
      <div class="intera">${spunta('Aliquota (controcampione) lasciata al cliente', `${k}.controcampione`)}</div>
      ${area('Note sul campione', `${k}.note`)}
    </div>
    <div class="azioni"><span class="spazio"></span>
      <button class="ghost piccolo" data-dup="${i}" ${b ? 'disabled' : ''}>Duplica campione</button>
      <button class="pericolo piccolo" data-del-camp="${i}" ${b || v.campioni.length === 1 ? 'disabled' : ''}>Togli campione</button></div>
    </fieldset>`;
  }).join('') + `<div class="azioni"><button id="add-camp" ${b ? 'disabled' : ''}>+ Aggiungi campione</button></div>`;
}
function collegaCampioni() {
  const v = corrente;
  const rinumera = () => v.campioni.forEach((c, i) => { c.n = i + 1; });
  const fatto = () => { modificato(); vistaVerbale(); };
  $('#add-camp').onclick = () => { v.campioni.push(nuovoCampione(v.campioni.length + 1, v)); fatto(); setTimeout(() => $$('.campione').pop().scrollIntoView({ behavior: 'smooth' }), 50); };
  $$('[data-dup]').forEach(b => b.onclick = () => {
    const c = JSON.parse(JSON.stringify(v.campioni[+b.dataset.dup])); c.denominazione += ' (copia)'; c.misure_campo = [];
    v.campioni.splice(+b.dataset.dup + 1, 0, c); rinumera(); fatto();
  });
  $$('[data-del-camp]').forEach(b => b.onclick = () => {
    const c = v.campioni[+b.dataset.delCamp];
    if (confirm(`Togliere il campione ${c.n} «${c.denominazione}»?`)) { v.campioni.splice(+b.dataset.delCamp, 1); rinumera(); fatto(); }
  });
  $$('[data-add-cont]').forEach(b => b.onclick = () => { const l = v.campioni[+b.dataset.addCont].contenitori; const prec = l[l.length - 1];
    l.push(prec ? { ...prec, n: l.length + 1 } : nuovoContenitore(1)); fatto(); });
  $$('[data-del-cont]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.delCont.split('.').map(Number); v.campioni[i].contenitori.splice(j, 1); fatto(); });
  $$('[data-add-mis]').forEach(b => b.onclick = () => { v.campioni[+b.dataset.addMis].misure_campo.push({ parametro: '', valore: '', um: '', strumento: '' }); fatto(); });
  $$('[data-del-mis]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.delMis.split('.').map(Number); v.campioni[i].misure_campo.splice(j, 1); fatto(); });
  $$('[data-gps]').forEach(b => b.onclick = () => {
    if (!navigator.geolocation) return avviso('Posizione non disponibile su questo dispositivo.');
    b.disabled = true; b.textContent = 'Rilevo…';
    navigator.geolocation.getCurrentPosition(p => {
      v.campioni[+b.dataset.gps].coordinate = `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)} (±${Math.round(p.coords.accuracy)} m)`;
      fatto();
    }, err => { avviso('Posizione non rilevata: ' + err.message); b.disabled = false; b.textContent = 'Rileva posizione'; },
    { enableHighAccuracy: true, timeout: 20000 });
  });
}

function pannelloAccettazione() {
  const v = corrente, a = v.accettazione, b = bloccato(v);
  return `
  <fieldset><legend>Trasporto e consegna al laboratorio</legend><div class="griglia tre">
    ${campo('Modalità di trasporto', 'accettazione.trasporto', { ph: 'contenitore refrigerato con siberini' })}
    ${campo('Temperatura di trasporto (°C)', 'accettazione.temperatura_trasporto', { tipo: 'number', step: '0.1' })}
    ${campo('Data prevista di consegna al laboratorio', 'accettazione.data_consegna_lab', { tipo: 'date' })}
  </div></fieldset>
  <fieldset><legend>Esito dell'accettazione</legend><div class="griglia">
    ${scelta('Esito', 'accettazione.esito', [['accettato', 'Campioni accettati'], ['riserva', 'Accettati con riserva'], ['non_accettato', 'Non accettati']], { classe: 'intera' })}
    <div class="intera"><div class="nota">Motivi della riserva o del rifiuto</div><div class="spunte">
      ${CFG.motivi_riserva.map(m => `<label class="spunta"><input type="checkbox" data-motivo="${esc(m)}" ${a.motivi_riserva.includes(m) ? 'checked' : ''} ${b ? 'disabled' : ''}> ${esc(m)}</label>`).join('')}
    </div></div>
    ${area('Note sull\'accettazione', 'accettazione.note', { ph: 'il cliente chiede di procedere comunque con le analisi…' })}
  </div></fieldset>
  <fieldset><legend>Dichiarazioni del cliente</legend><div class="griglia">
    <div class="intera spunte">
      ${spunta('Il cliente o un suo incaricato era presente al prelievo', 'dichiarazioni.presente_al_prelievo')}
      ${spunta('Al cliente è stata lasciata un\'aliquota del campione', 'dichiarazioni.controcampione_consegnato')}
      ${spunta('Il cliente ha preso visione dell\'informativa sul trattamento dei dati personali', 'dichiarazioni.privacy')}
    </div>
    ${area('Osservazioni del cliente', 'dichiarazioni.osservazioni_cliente')}
  </div></fieldset>`;
}
function collegaAccettazione() {
  $$('[data-motivo]').forEach(el => el.onchange = () => {
    const l = corrente.accettazione.motivi_riserva, m = el.dataset.motivo;
    if (el.checked && !l.includes(m)) l.push(m);
    if (!el.checked && l.includes(m)) l.splice(l.indexOf(m), 1);
    modificato();
  });
}

/* ---------- Firme ---------- */
function pannelloFirme() {
  const v = corrente, err = controlli(v), imp = impronta(v);
  const box = (chi, titolo, nomeDefault) => {
    const f = v.firme[chi];
    const scaduta = f && f.impronta !== imp;
    return `<div class="firma-box"><h3>${titolo}</h3>
      ${f ? `${scaduta ? '<div class="attenzione">I dati sono cambiati dopo questa firma: va ripetuta.</div>' : ''}
        <img class="firma" src="${f.immagine}" alt="Firma di ${esc(f.nome)}">
        <p>${esc(f.nome)}${f.qualifica ? ' — ' + esc(f.qualifica) : ''} · firmato il ${dataOraIt(f.data)}</p>
        ${bloccato(v) ? '' : `<button class="ghost piccolo" data-rifirma="${chi}">Cancella e firma di nuovo</button>`}`
      : `<div class="griglia"><label class="campo obbl"><span>Nome e cognome</span><input id="nome-${chi}" value="${esc(nomeDefault)}"></label>
        <label class="campo"><span>Qualifica / ruolo</span><input id="qual-${chi}" value="${chi === 'tecnico' ? 'Tecnico campionatore' : ''}"></label></div>
        <p class="nota">Firmare nel riquadro con il dito o con la penna.</p>
        <canvas class="firma" id="tela-${chi}"></canvas>
        <div class="azioni"><button class="ghost piccolo" data-pulisci="${chi}">Pulisci</button><span class="spazio"></span>
        <button data-conferma="${chi}" ${err.length ? 'disabled' : ''}>Conferma la firma</button></div>`}
    </div>`;
  };
  return `${err.length ? `<div class="errori"><b>Prima di firmare vanno completati questi dati:</b><ul>${err.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`
      : '<div class="ok">Dati completi: il verbale si può firmare. Le firme sottoscrivono i dati così come sono adesso.</div>'}
    ${box('tecnico', 'Firma del tecnico del laboratorio', v.sopralluogo.tecnico)}
    ${box('cliente', 'Firma del cliente o del suo incaricato', v.cliente.referente)}`;
}

function collegaFirme() {
  const tele = {};
  $$('canvas.firma').forEach(c => { tele[c.id.replace('tela-', '')] = preparaTela(c); });
  $$('[data-pulisci]').forEach(b => b.onclick = () => tele[b.dataset.pulisci].pulisci());
  $$('[data-rifirma]').forEach(b => b.onclick = () => { corrente.firme[b.dataset.rifirma] = null; modificato(); vistaVerbale(); });
  $$('[data-conferma]').forEach(b => b.onclick = () => {
    const chi = b.dataset.conferma, t = tele[chi];
    const nome = $(`#nome-${chi}`).value.trim();
    if (!nome) return avviso('Scrivere nome e cognome di chi firma.');
    if (t.vuota()) return avviso('Il riquadro della firma è vuoto.');
    corrente.firme[chi] = { nome, qualifica: $(`#qual-${chi}`).value.trim(), data: adesso(), immagine: t.png(), impronta: impronta(corrente) };
    modificato(); vistaVerbale();
    if (corrente.firme.tecnico && corrente.firme.cliente) avviso('Firme raccolte. Ora si chiude il verbale dalla linguetta «Chiusura e invio».', 5000);
  });
}

function preparaTela(canvas) {
  const ctx = canvas.getContext('2d');
  let tratti = 0, giu = false, ultimo = null;
  const dim = () => {
    const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    canvas.width = r.width * dpr; canvas.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b2a6b';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, r.width, r.height);
  };
  dim();
  const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure || 0.5 }; };
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch { /* non indispensabile */ }
    giu = true; ultimo = pos(e); tratti++;
    ctx.beginPath(); ctx.arc(ultimo.x, ultimo.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#0b2a6b'; ctx.fill(); });
  canvas.addEventListener('pointermove', e => {
    if (!giu) return; e.preventDefault();
    let evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    if (!evs.length) evs = [e];
    for (const ev of evs) { const q = pos(ev); ctx.lineWidth = e.pointerType === 'pen' ? 1.6 + q.p * 2.8 : 3;
      ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(q.x, q.y); ctx.stroke(); ultimo = q; }
  });
  const su = () => { giu = false; };
  canvas.addEventListener('pointerup', su); canvas.addEventListener('pointercancel', su);
  /* La firma si salva ridotta a 600 px di larghezza: basta per la stampa e tiene leggeri archivio e PDF. */
  const png = () => {
    const w = 600, h = Math.round(canvas.height / canvas.width * w);
    const t = document.createElement('canvas'); t.width = w; t.height = h;
    const c = t.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.drawImage(canvas, 0, 0, w, h);
    return t.toDataURL('image/png');
  };
  return { pulisci() { tratti = 0; dim(); }, vuota: () => tratti === 0, png };
}

/* ---------- Chiusura ed esportazione ---------- */
function pannelloChiusura() {
  const v = corrente, imp = impronta(v), err = controlli(v);
  const firmeOk = ['tecnico', 'cliente'].every(c => v.firme[c] && v.firme[c].impronta === imp);
  if (v.stato === 'annullato') return '<p>Il verbale è annullato: non si esporta.</p>';
  if (!bloccato(v)) {
    return `<h2>Chiusura del verbale</h2>
      ${err.length ? `<div class="errori">Ci sono ancora ${err.length} dati mancanti: vedere la linguetta «Firme».</div>` : ''}
      ${!firmeOk ? '<div class="attenzione">Servono le firme valide del tecnico e del cliente.</div>' : '<div class="ok">Dati completi e firme valide.</div>'}
      <p>Chiudendo il verbale i dati e le firme si bloccano e il verbale riceve un'impronta digitale (SHA-256) che verrà stampata sul PDF
        e controllata al momento della registrazione in Elaboranet. Dopo la chiusura non si può più modificare: un errore si corregge annullando il verbale e facendone uno nuovo.</p>
      <div class="azioni"><button id="chiudi" ${err.length || !firmeOk ? 'disabled' : ''}>Chiudi e blocca il verbale</button><span class="spazio"></span>
        <button class="pericolo" id="annulla">Annulla il verbale</button></div>`;
  }
  return `<h2>Invio</h2>
    <p>Il verbale produce due file: il <b>PDF</b> (copia per il cliente e per l'archivio) e il file <b>dati (.json)</b>, che Claude legge per registrare i campioni in Elaboranet.
       Condividerli entrambi nella cartella di Google Drive <b>Verbali campo/da registrare</b>.</p>
    <div class="azioni">
      <button id="condividi">Condividi PDF e dati</button>
      <button class="ghost" id="scarica">Scarica i due file</button>
      <button class="ghost" id="vedi-pdf">Apri il PDF</button>
      <span class="spazio"></span><button class="pericolo" id="annulla">Annulla il verbale</button>
    </div>
    <p class="nota">Impronta SHA-256 del verbale:<br><span class="impronta">${v.chiusura.impronta}</span></p>
    ${v.esportazioni.length ? `<p class="nota">Esportazioni: ${v.esportazioni.map(e => `${dataOraIt(e.data)} (${e.modo})`).join(' · ')}</p>` : ''}`;
}

function collegaChiusura() {
  const v = corrente;
  const ch = $('#chiudi');
  if (ch) ch.onclick = async () => {
    if (!confirm('Chiudere il verbale? Dopo non sarà più modificabile.')) return;
    v.stato = 'firmato';
    v.chiusura = { data: adesso(), impronta: sha256(jsonStabile({ contenuto: contenuto(v), firme: v.firme })) };
    await DB.salva(v); vistaVerbale(); avviso('Verbale chiuso. Ora si può inviare.');
  };
  $('#annulla')?.addEventListener('click', async () => {
    const motivo = prompt('Motivo dell\'annullamento (resta scritto sul verbale):');
    if (!motivo || !motivo.trim()) return;
    v.stato = 'annullato'; v.annullamento = { data: adesso(), motivo: motivo.trim() };
    await DB.salva(v); vistaVerbale();
  });
  const file = () => {
    const base = `Verbale_${v.numero.replace(/\//g, '-')}_${(v.cliente.ragione_sociale || '').replace(/[^\w]+/g, '_').slice(0, 40)}`;
    return [new File([creaPdf(v)], base + '.pdf', { type: 'application/pdf' }),
      new File([JSON.stringify(datiEsportati(v), null, 2)], base + '.json', { type: 'application/json' })];
  };
  const segna = async modo => { v.esportazioni.push({ data: adesso(), modo }); if (v.stato === 'firmato') v.stato = 'esportato'; await DB.salva(v); vistaVerbale(); };
  $('#condividi')?.addEventListener('click', async () => {
    const f = file();
    if (!navigator.canShare || !navigator.canShare({ files: f })) { avviso('Condivisione non disponibile qui: uso lo scaricamento.'); scarica(f); return segna('scaricato'); }
    try { await navigator.share({ files: f, title: `Verbale ${v.numero}` }); segna('condiviso'); }
    catch (e) { if (e.name !== 'AbortError') avviso('Condivisione non riuscita: ' + e.message); }
  });
  $('#scarica')?.addEventListener('click', () => { scarica(file()); segna('scaricato'); });
  $('#vedi-pdf')?.addEventListener('click', () => { const u = URL.createObjectURL(file()[0]); window.open(u, '_blank'); });
}
function scarica(files) {
  files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  }, i * 400));
}

/* Il file dati per Claude: il verbale com'è, con l'impronta, e la corrispondenza con i campi di Elaboranet. */
function datiEsportati(v) {
  return {
    ...v,
    esportato_il: adesso(),
    verifica: { algoritmo: 'SHA-256 di jsonStabile({contenuto, firme})', impronta: v.chiusura.impronta },
  };
}

/* ---------- PDF ---------- */
function creaPdf(v) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const M = 14, L = 210 - 2 * M, FONDO = 280;
  let y = M;
  const nuovaPagina = () => { doc.addPage(); y = M; };
  const spazio = h => { if (y + h > FONDO) nuovaPagina(); };
  const testo = (t, x, yy, opt = {}) => doc.text(String(t ?? ''), x, yy, opt);

  // Intestazione
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); testo(v.laboratorio.nome, M, y + 4);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  testo([v.laboratorio.indirizzo, v.laboratorio.telefono, v.laboratorio.email].filter(Boolean).join(' · '), M, y + 9);
  if (v.laboratorio.accreditamento) testo(v.laboratorio.accreditamento, M, y + 13);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
  testo(`Verbale n. ${v.numero}`, 210 - M, y + 4, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); testo(`del ${dataIt(v.sopralluogo.data)}`, 210 - M, y + 9, { align: 'right' });
  y += 17; doc.setDrawColor(31, 95, 122); doc.setLineWidth(0.6); doc.line(M, y, 210 - M, y); y += 7;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  testo(v.tipo === 'prelievo' ? 'VERBALE DI PRELIEVO E ACCETTAZIONE CAMPIONI' : 'VERBALE DI ACCETTAZIONE CAMPIONI', 105, y, { align: 'center' }); y += 6;

  const sezione = t => { spazio(12); y += 2; doc.setFillColor(232, 241, 245); doc.rect(M, y, L, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(31, 95, 122); testo(t, M + 2, y + 5); doc.setTextColor(0); y += 9; };
  /* Coppie etichetta/valore su due colonne, con a capo. */
  const coppie = (righe, colonne = 2) => {
    const w = L / colonne;
    for (let i = 0; i < righe.length; i += colonne) {
      const gruppo = righe.slice(i, i + colonne);
      const blocchi = gruppo.map(([et, val, intera]) => {
        const larg = intera ? L : w - 3;
        doc.setFontSize(9.5); return doc.splitTextToSize(String(val || '—'), larg);
      });
      const h = 4 + Math.max(...blocchi.map(b => b.length)) * 4.3;
      spazio(h + 1);
      gruppo.forEach(([et], j) => {
        const x = M + j * w;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(93, 104, 115); testo(et, x, y + 2.5);
        doc.setTextColor(0); doc.setFontSize(9.5); testo(blocchi[j], x, y + 6.5);
      });
      y += h + 1;
    }
  };
  const intera = (et, val) => coppie([[et, val, true]], 1);
  const tabella = (intest, righe, larghezze) => {
    const tot = larghezze.reduce((a, b) => a + b, 0); const ws = larghezze.map(x => x / tot * L);
    const riga = (celle, grassetto) => {
      doc.setFont('helvetica', grassetto ? 'bold' : 'normal'); doc.setFontSize(8.5);
      const bl = celle.map((c, i) => doc.splitTextToSize(String(c ?? ''), ws[i] - 2));
      const h = Math.max(...bl.map(b => b.length)) * 3.8 + 2.2;
      spazio(h); let x = M;
      if (grassetto) { doc.setFillColor(242, 243, 245); doc.rect(M, y, L, h, 'F'); }
      bl.forEach((b, i) => { testo(b, x + 1, y + 3.6); x += ws[i]; });
      doc.setDrawColor(201, 207, 214); doc.setLineWidth(0.2); doc.line(M, y + h, M + L, y + h); y += h;
    };
    riga(intest, true); righe.forEach(r => riga(r, false)); y += 2;
  };
  const sn = b => b ? 'Sì' : 'No';

  sezione('Cliente');
  coppie([['Ragione sociale', v.cliente.ragione_sociale], ['P. IVA / C.F.', v.cliente.partita_iva],
    ['Indirizzo sede', v.cliente.indirizzo], ['Stabilimento / sito', v.cliente.stabilimento],
    ['Referente', v.cliente.referente], ['Telefono', v.cliente.telefono],
    ['Email per il RdP', v.cliente.email_rdp], ['Rif. ordine / preventivo', v.cliente.rif_ordine]]);

  const s = v.sopralluogo;
  sezione('Sopralluogo');
  coppie([['Data', dataIt(s.data)], ['Orario', [s.ora_inizio, s.ora_fine].filter(Boolean).join(' – ')],
    ['Luogo di prelievo', s.luogo], ['Comune', s.comune],
    ['Tecnico campionatore', s.tecnico], ['Altri operatori', s.altri_operatori],
    ['Piano di campionamento', s.piano_campionamento], ['Condizioni ambientali', [s.condizioni_ambientali, s.temperatura_aria !== '' ? `T aria ${s.temperatura_aria} °C` : ''].filter(Boolean).join(' – ')]]);
  if (s.scopo) intera('Scopo del campionamento', s.scopo);

  const tipi = { istantaneo: 'Istantaneo', composito: 'Composito / medio', medio_3h: 'Medio 3 ore', medio_24h: 'Medio 24 ore', incrementi: 'Per incrementi' };
  v.campioni.forEach(c => {
    sezione(`Campione ${c.n} — ${c.denominazione}`);
    coppie([['Matrice', c.matrice], ['Punto di prelievo', c.punto_prelievo],
      ['Data e ora di prelievo', `${dataIt(c.data_prelievo)} ${c.ora_prelievo || ''}`], ['Modalità di campionamento', c.modalita_campionamento],
      ['Tipo di campione', tipi[c.tipo_campione]], ['Lotto', c.lotto],
      ['Aspetto', c.aspetto], ['Temperatura del campione', c.temperatura_campione !== '' ? `${c.temperatura_campione} °C` : ''],
      ['Quantità prelevata', c.quantita !== '' ? `${c.quantita} ${c.um_quantita}` : ''], ['Coordinate', c.coordinate]]);
    if (c.analisi_richieste) intera('Analisi richieste', c.analisi_richieste);
    tabella(['N°', 'Materiale', 'Chiusura', 'Volume', 'Stabilizzazione', 'Conservazione'],
      c.contenitori.map(k => [k.n, k.materiale, k.chiusura, k.volume, k.stabilizzazione, k.conservazione]), [8, 22, 28, 14, 28, 28]);
    if (c.misure_campo.length) tabella(['Misura in campo', 'Valore', 'U.M.', 'Strumento'],
      c.misure_campo.map(m => [m.parametro, m.valore, m.um, m.strumento]), [40, 18, 16, 26]);
    const peric = [['infiammabile', 'infiammabile'], ['corrosivo', 'irritante o corrosivo'], ['tossico', 'nocivo o tossico'],
      ['patogeni', 'agenti patogeni'], ['contatto', 'pericoloso per contatto']].filter(([k]) => c.sicurezza[k]).map(([, t]) => t);
    coppie([['Sicurezza', [peric.join(', ') || 'nessun pericolo segnalato', c.sicurezza.note].filter(Boolean).join(' – ')],
      ['Aliquota lasciata al cliente', sn(c.controcampione)]]);
    if (c.note) intera('Note sul campione', c.note);
  });

  const a = v.accettazione;
  sezione('Trasporto e accettazione');
  const esiti = { accettato: 'Campioni accettati', riserva: 'Accettati con riserva', non_accettato: 'Non accettati' };
  coppie([['Modalità di trasporto', a.trasporto], ['Temperatura di trasporto', a.temperatura_trasporto !== '' ? `${a.temperatura_trasporto} °C` : ''],
    ['Consegna prevista al laboratorio', dataIt(a.data_consegna_lab)], ['Esito', esiti[a.esito]]]);
  if (a.motivi_riserva.length) intera('Motivi della riserva', a.motivi_riserva.join('; '));
  if (a.note) intera('Note sull\'accettazione', a.note);

  const d = v.dichiarazioni;
  sezione('Dichiarazioni');
  coppie([['Cliente presente al prelievo', sn(d.presente_al_prelievo)], ['Aliquota consegnata al cliente', sn(d.controcampione_consegnato)],
    ['Presa visione informativa privacy', sn(d.privacy)], ['', '']]);
  if (d.osservazioni_cliente) intera('Osservazioni del cliente', d.osservazioni_cliente);

  spazio(66); /* firme e impronta restano sulla stessa pagina */
  sezione('Firme');
  const firma = (f, titolo, x) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(93, 104, 115); testo(titolo, x, y + 3); doc.setTextColor(0);
    if (f) {
      const pr = doc.getImageProperties(f.immagine); let w = 85, h = w * pr.height / pr.width;
      if (h > 26) { h = 26; w = h * pr.width / pr.height; }
      doc.addImage(f.immagine, 'PNG', x, y + 5, w, h, undefined, 'FAST');
      doc.setFontSize(9); testo(`${f.nome}${f.qualifica ? ' – ' + f.qualifica : ''}`, x, y + 36);
      doc.setFontSize(7.5); testo(`Firmato il ${dataOraIt(f.data)}`, x, y + 40);
    }
  };
  firma(v.firme.tecnico, 'Il tecnico del laboratorio', M);
  firma(v.firme.cliente, 'Il cliente o suo incaricato', M + L / 2 + 2);
  y += 44;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(93, 104, 115);
  testo(`Verbale chiuso il ${dataOraIt(v.chiusura?.data)}. Impronta SHA-256 dei dati e delle firme:`, M, y);
  doc.setFont('courier', 'normal'); testo(v.chiusura?.impronta || '(verbale non chiuso)', M, y + 4); doc.setFont('helvetica', 'normal');
  doc.setTextColor(0);

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(93, 104, 115);
    testo(`Verbale n. ${v.numero} – ${v.cliente.ragione_sociale}`, M, 290);
    testo(`Pagina ${i} di ${n}`, 210 - M, 290, { align: 'right' });
    if (v.stato === 'annullato') { doc.setFontSize(48); doc.setTextColor(200, 40, 40); testo('ANNULLATO', 105, 160, { align: 'center', angle: 30 }); }
    doc.setTextColor(0);
  }
  return doc.output('blob');
}

/* ---------- Impostazioni ---------- */
function vistaImpostazioni() {
  corrente = null; $('#titolo').textContent = 'Impostazioni';
  const L = CFG.laboratorio;
  const lista = (k, t) => `<label class="campo intera"><span>${t} (una voce per riga)</span><textarea rows="5" data-lista="${k}">${esc(CFG[k].join('\n'))}</textarea></label>`;
  $('#app').innerHTML = `
    <fieldset><legend>Laboratorio (intestazione del PDF)</legend><div class="griglia">
      <label class="campo intera"><span>Nome</span><input data-lab="nome" value="${esc(L.nome)}"></label>
      <label class="campo intera"><span>Indirizzo</span><input data-lab="indirizzo" value="${esc(L.indirizzo)}"></label>
      <label class="campo"><span>Telefono</span><input data-lab="telefono" value="${esc(L.telefono)}"></label>
      <label class="campo"><span>Email</span><input data-lab="email" value="${esc(L.email)}"></label>
      <label class="campo intera"><span>Accreditamento</span><input data-lab="accreditamento" value="${esc(L.accreditamento)}" placeholder="Laboratorio accreditato ACCREDIA n. …"></label>
    </div></fieldset>
    <fieldset><legend>Numerazione</legend><div class="griglia">
      <label class="campo"><span>Sigla di questo tablet (nel numero: 001/<b>A</b>/26)</span><input id="sigla" value="${esc(CFG.sigla)}" maxlength="4"></label>
      <p class="nota">Ogni tablet deve avere una sigla diversa, così i numeri dei verbali non si sovrappongono.
      Ultimo numero usato quest'anno: ${CFG.progressivi[String(new Date().getFullYear()).slice(2)] || 0}.</p>
    </div></fieldset>
    <fieldset><legend>Elenchi (le voci devono coincidere con le tabelle codificate di Elaboranet)</legend><div class="griglia">
      ${lista('tecnici', 'Tecnici campionatori')}${lista('matrici', 'Matrici')}${lista('metodi', 'Modalità di campionamento')}
      ${lista('aspetti', 'Aspetto del campione')}${lista('materiali', 'Materiali dei contenitori')}${lista('chiusure', 'Chiusure')}
      ${lista('stabilizzazioni', 'Stabilizzazioni')}${lista('conservazioni', 'Conservazione')}${lista('motivi_riserva', 'Motivi di riserva')}
    </div></fieldset>
    <div class="azioni"><button id="salva-imp">Salva</button><button class="ghost" id="esporta-imp">Esporta impostazioni</button>
      <label class="bottone ghost" style="background:#fff;color:var(--blu)">Importa impostazioni<input type="file" id="importa-imp" accept=".json" hidden></label>
      <span class="spazio"></span><button class="ghost" id="torna">Torna all'elenco</button></div>
    <p class="nota">Esporta/importa serve a configurare allo stesso modo più tablet (la sigla resta quella di ciascun tablet).</p>`;
  $('#salva-imp').onclick = async () => {
    $$('[data-lab]').forEach(el => { CFG.laboratorio[el.dataset.lab] = el.value.trim(); });
    $$('[data-lista]').forEach(el => { CFG[el.dataset.lista] = el.value.split('\n').map(x => x.trim()).filter(Boolean); });
    CFG.sigla = $('#sigla').value.trim().toUpperCase() || 'A';
    await DB.salvaConfig(CFG); avviso('Impostazioni salvate.');
  };
  $('#esporta-imp').onclick = () => { const { progressivi, sigla, ...resto } = CFG;
    scarica([new File([JSON.stringify(resto, null, 2)], 'impostazioni-verbale-campo.json', { type: 'application/json' })]); };
  $('#importa-imp').onchange = async e => {
    try { const dati = JSON.parse(await e.target.files[0].text()); const { progressivi, sigla, ...resto } = dati;
      Object.assign(CFG, resto); await DB.salvaConfig(CFG); vistaImpostazioni(); avviso('Impostazioni importate.'); }
    catch (err) { avviso('File non valido: ' + err.message); }
  };
  $('#torna').onclick = vistaElenco;
}

/* ---------- Avvio ---------- */
function statoRete() { const el = $('#rete'); el.textContent = navigator.onLine ? 'In linea' : 'Senza rete'; }
async function avvio() {
  CFG = Object.assign(JSON.parse(JSON.stringify(IMPOSTAZIONI_BASE)), (await DB.leggiConfig()) || {});
  VERBALI = await DB.tutti();
  $('#btn-home').onclick = vistaElenco;
  addEventListener('online', statoRete); addEventListener('offline', statoRete); statoRete();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage?.persist) navigator.storage.persist();
  vistaElenco();
}
avvio().catch(e => { document.body.innerHTML = `<p style="padding:20px">Errore all'avvio: ${esc(e.message)}</p>`; });
