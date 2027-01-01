import { Framer } from './frames.js';

class SelaPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.encoder = new Framer(sampleRate, (pcm, peak) =>
      this.port.postMessage({ pcm, peak }, [pcm]),
    );
    // Capture teardown asks for the buffered partial frame before disconnecting.
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'flush') this.encoder.flush();
    };
  }
  process(inputs) {
    // The AudioWorkletNode's explicit mono channel count requests browser downmixing.
    const mono = inputs[0]?.[0];
    if (mono) this.encoder.push(mono);
    return true;
  }
}
registerProcessor('sela-pcm', SelaPCM);
