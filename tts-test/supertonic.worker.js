// Supertonic 3 (int8, telefondaki modelin aynısı) - 5 adım, uygulamayla aynı.
import { ort, loadTextToSpeechFrom, loadVoiceStyle } from './supertonic-helper.js';
const INT8 = 'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/main/';
const ORIG = 'https://huggingface.co/Supertone/supertonic-3/resolve/main/';
let tts, style, steps = 5;
const send = (m, t) => postMessage(m, t || []);
onmessage = async ({ data: m }) => {
  try {
    if (m.cmd === 'load') {
      ort.env.wasm.numThreads = m.threads;
      const t0 = performance.now();
      const opts = { executionProviders: m.device === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' };
      ({ textToSpeech: tts } = await loadTextToSpeechFrom({
        ttsJson: INT8 + 'tts.json',
        durationPredictor: INT8 + 'duration_predictor.int8.onnx',
        textEncoder: INT8 + 'text_encoder.int8.onnx',
        vectorEstimator: INT8 + 'vector_estimator.int8.onnx',
        vocoder: INT8 + 'vocoder.int8.onnx',
        unicodeIndexer: ORIG + 'onnx/unicode_indexer.json',
      }, opts, (name, i, n) => send({ type: 'progress', text: `${name} (${i}/${n})` })));
      style = await loadVoiceStyle([ORIG + `voice_styles/${m.voice || 'F1'}.json`]);
      send({ type: 'loaded', ms: performance.now() - t0, downloadMB: 141 });
    } else if (m.cmd === 'gen') {
      const t0 = performance.now();
      const { wav } = await tts.call(m.text, m.lang, style, steps, 1.05, 0);
      const samples = Float32Array.from(wav);
      send({ type: 'gen', ms: performance.now() - t0, sr: tts.sampleRate, samples }, [samples.buffer]);
    }
  } catch (e) { send({ type: 'error', message: String(e && e.message || e) }); }
};
