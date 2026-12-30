const TEXT = {
  tr: ['Kütüphane sabah dokuzda açılır ve akşam sekizde kapanır.', 'Her öğrenci iki hafta boyunca beş belgeye kadar ödünç alabilir.', 'Geç iade edilen belgeler için günlük küçük bir ücret alınır.'],
  de: ['Die Straßenbahnhaltestelle befindet sich gegenüber der Universitätsbibliothek.', 'Über fünfzig Ärzte äußerten sich zu den Ergebnissen.', 'Die Bibliothek öffnet morgens um neun Uhr und schließt abends um acht.'],
  en: ['The library opens at nine in the morning and closes at eight in the evening.', 'Every student may borrow up to five documents for two weeks.', 'A small daily fee is charged for late returns.'],
};
const ENGINES = [
  { id: 'supertonic-tr', name: 'Supertonic 3 · Türkçe', worker: 'supertonic.worker.js', lang: 'tr', voice: 'F1' },
  { id: 'supertonic-en', name: 'Supertonic 3 · English', worker: 'supertonic.worker.js', lang: 'en', voice: 'M1' },
  { id: 'piper-de', name: 'Piper Thorsten · Deutsch', worker: 'piper.worker.js', lang: 'de', voice: 'de_DE-thorsten-medium' },
  { id: 'piper-en', name: 'Piper Lessac · English', worker: 'piper.worker.js', lang: 'en', voice: 'en_US-lessac-medium' },
  { id: 'kokoro-en', name: 'Kokoro · English', worker: 'kokoro.worker.js', lang: 'en', voice: 'af_heart' },
];
const $ = (id) => document.getElementById(id);
const results = [];
const hasGPU = !!navigator.gpu;
const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
let busy = false;

$('env').textContent = `${navigator.hardwareConcurrency || '?'} çekirdek · bellek ${navigator.deviceMemory ? navigator.deviceMemory + ' GB+' : 'bilinmiyor'} · WebGPU ${hasGPU ? 'var' : 'yok'} · iş parçacığı ${threads}${self.crossOriginIsolated ? '' : ' (tek)'}`;
if (!hasGPU) $('gpuOpt').disabled = true;
$('coi').checked = localStorage.getItem('lf-coi') === '1';
$('coi').onchange = async (e) => {
  localStorage.setItem('lf-coi', e.target.checked ? '1' : '0');
  if (!e.target.checked && navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  location.reload();
};
const log = (s) => { $('log').textContent += s + '\n'; };
const status = (s) => { $('status').textContent = s; };
const fmt = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' sn';
const rtfClass = (r) => r < 0.5 ? 'good' : r <= 1 ? 'mid' : 'bad';

for (const e of ENGINES) {
  const b = document.createElement('button');
  b.textContent = e.name; b.onclick = () => runOne(e);
  $('buttons').appendChild(b);
}
$('all').onclick = async () => { for (const e of ENGINES) await runOne(e); };
$('copy').onclick = async () => {
  const text = JSON.stringify({ ua: navigator.userAgent, cores: navigator.hardwareConcurrency, memGB: navigator.deviceMemory, webgpu: hasGPU, threads, coi: self.crossOriginIsolated, results: results.map(({ audio, ...r }) => r) }, null, 1);
  try { await navigator.clipboard.writeText(text); status('Sonuçlar panoya kopyalandı.'); } catch { prompt('Kopyala:', text); }
};

function call(worker, msg) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') status(data.text);
      else if (data.type === 'error') reject(new Error(data.message));
      else resolve(data);
    };
    worker.onerror = (ev) => reject(new Error(ev.message || 'worker hatası'));
    worker.postMessage(msg);
  });
}

async function runOne(e) {
  if (busy) return; busy = true;
  document.querySelectorAll('button').forEach((b) => b.disabled = true);
  const device = document.querySelector('input[name=dev]:checked').value;
  const row = { engine: e.name, device, threads };
  const w = new Worker(e.worker, { type: 'module' });
  try {
    status(`${e.name}: model yükleniyor…`);
    const loaded = await call(w, { cmd: 'load', device, threads, voice: e.voice });
    row.loadMs = Math.round(loaded.ms); row.downloadMB = loaded.downloadMB;
    log(`${e.name} [${device}] yüklendi: ${fmt(loaded.ms)}`);
    const chunks = []; let genMs = 0, audioS = 0, warmGen = 0, warmAudio = 0;
    for (const [i, text] of TEXT[e.lang].entries()) {
      status(`${e.name}: cümle ${i + 1}/${TEXT[e.lang].length}…`);
      const r = await call(w, { cmd: 'gen', text, lang: e.lang });
      const dur = r.samples.length / r.sr;
      if (i === 0) row.firstMs = Math.round(r.ms); else { warmGen += r.ms; warmAudio += dur; }
      genMs += r.ms; audioS += dur; row.sr = r.sr;
      chunks.push(r.samples, new Float32Array(Math.round(r.sr * 0.3)));
      log(`  ${i + 1}: ${fmt(r.ms)} → ${dur.toFixed(2)} sn ses (RTF ${(r.ms / 1000 / dur).toFixed(2)})${r.phonemizeMs ? ` · fonem ${Math.round(r.phonemizeMs)} ms` : ''}`);
    }
    row.rtf = +(genMs / 1000 / audioS).toFixed(3);
    row.rtfWarm = warmAudio ? +(warmGen / 1000 / warmAudio).toFixed(3) : null;
    row.audioS = +audioS.toFixed(2);
    const total = chunks.reduce((n, c) => n + c.length, 0), all = new Float32Array(total);
    let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    row.audio = all;
    status(`${e.name}: tamam.`);
  } catch (err) {
    row.error = err.message; log(`${e.name} HATA: ${err.message}`); status(`${e.name}: hata – ${err.message}`);
  } finally {
    w.terminate();
    results.push(row); render();
    busy = false; document.querySelectorAll('button').forEach((b) => b.disabled = false);
    if (!hasGPU) $('gpuOpt').disabled = true;
  }
}

function play(row) {
  const ctx = new (self.AudioContext || self.webkitAudioContext)();
  const buf = ctx.createBuffer(1, row.audio.length, row.sr);
  buf.copyToChannel(row.audio, 0);
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
}

function render() {
  const tb = $('results'); tb.innerHTML = '';
  for (const r of results) {
    const tr = document.createElement('tr');
    if (r.error) tr.innerHTML = `<td>${r.engine}</td><td>${r.device}</td><td colspan="5" class="bad">Hata: ${r.error}</td>`;
    else {
      tr.innerHTML = `<td>${r.engine}</td><td>${r.device}${r.threads > 1 ? ` ×${r.threads}` : ''}</td><td>${fmt(r.loadMs)}<br><small>~${r.downloadMB} MB</small></td><td>${fmt(r.firstMs)}</td><td class="${rtfClass(r.rtf)}">${r.rtf.toFixed(2).replace('.', ',')}${r.rtfWarm != null ? `<br><small>ısınmış ${r.rtfWarm.toFixed(2).replace('.', ',')}</small>` : ''}</td><td>${r.audioS.toFixed(1).replace('.', ',')} sn</td><td></td>`;
      const b = document.createElement('button'); b.textContent = '▶︎'; b.onclick = () => play(r);
      tr.lastChild.appendChild(b);
    }
    tb.appendChild(tr);
  }
}
