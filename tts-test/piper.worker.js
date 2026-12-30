// Piper (VITS). Model bir kez yüklenir; fonemleyici piper-phonemize (WebAssembly, espeak-ng).
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.webgpu.bundle.min.mjs';
import { createPiperPhonemize } from 'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/dist/piper-DeOu3H9E.js';
const PH = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';
const REV = 'v1.0.0';
const VOICES = {
  'de_DE-thorsten-medium': `de/de_DE/thorsten/medium/de_DE-thorsten-medium`,
  'en_US-lessac-medium': `en/en_US/lessac/medium/en_US-lessac-medium`,
};
let session, cfg;
const send = (m, t) => postMessage(m, t || []);
function phonemize(text, voice) {
  return new Promise(async (resolve, reject) => {
    try {
      const mod = await createPiperPhonemize({
        print: (l) => resolve(JSON.parse(l).phoneme_ids),
        printErr: (l) => reject(new Error(l)),
        locateFile: (f) => f.endsWith('.wasm') ? PH + '.wasm' : f.endsWith('.data') ? PH + '.data' : f,
      });
      mod.callMain(['-l', voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
    } catch (e) { reject(e); }
  });
}
onmessage = async ({ data: m }) => {
  try {
    if (m.cmd === 'load') {
      ort.env.wasm.numThreads = m.threads;
      const t0 = performance.now();
      const base = `https://huggingface.co/rhasspy/piper-voices/resolve/${REV}/${VOICES[m.voice]}`;
      cfg = await (await fetch(base + '.onnx.json')).json();
      send({ type: 'progress', text: 'model indiriliyor' });
      const buf = await (await fetch(base + '.onnx')).arrayBuffer();
      session = await ort.InferenceSession.create(buf, { executionProviders: m.device === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'] });
      await phonemize('a', cfg.espeak.voice); // espeak verisini önceden indir
      send({ type: 'loaded', ms: performance.now() - t0, downloadMB: Math.round(buf.byteLength / 1e6) + 18 });
    } else if (m.cmd === 'gen') {
      const t0 = performance.now();
      const ids = await phonemize(m.text, cfg.espeak.voice);
      const tPh = performance.now() - t0;
      const inf = cfg.inference || {};
      const feeds = {
        input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, inf.length_scale ?? 1, inf.noise_w ?? 0.8]), [3]),
      };
      if (cfg.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
      const out = await session.run(feeds);
      const samples = Float32Array.from(out.output.data);
      send({ type: 'gen', ms: performance.now() - t0, phonemizeMs: tPh, sr: cfg.audio.sample_rate, samples }, [samples.buffer]);
    }
  } catch (e) { send({ type: 'error', message: String(e && e.message || e) }); }
};
