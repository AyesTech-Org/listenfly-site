// Kokoro 82M (kokoro-js, Apache-2.0). Yalnız İngilizce sesler.
import { KokoroTTS } from 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
let tts;
const send = (m, t) => postMessage(m, t || []);
onmessage = async ({ data: m }) => {
  try {
    if (m.cmd === 'load') {
      const t0 = performance.now();
      const dtype = m.device === 'webgpu' ? 'fp32' : 'q8';
      tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype, device: m.device,
        progress_callback: (p) => { if (p.status === 'progress') send({ type: 'progress', text: `${p.file} %${Math.round(p.progress)}` }); },
      });
      send({ type: 'loaded', ms: performance.now() - t0, downloadMB: dtype === 'fp32' ? 326 : 92 });
    } else if (m.cmd === 'gen') {
      const t0 = performance.now();
      const a = await tts.generate(m.text, { voice: m.voice || 'af_heart' });
      const samples = a.audio;
      send({ type: 'gen', ms: performance.now() - t0, sr: a.sampling_rate, samples }, [samples.buffer]);
    }
  } catch (e) { send({ type: 'error', message: String(e && e.message || e) }); }
};
