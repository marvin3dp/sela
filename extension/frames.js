// Streaming area resampler. One input sample spans 16,000 integer units;
// one output sample spans `rate`. Carry partial samples across render quanta.
export class Framer {
  constructor(rate, emit) {
    this.rate = rate;
    this.emit = emit;
    this.left = rate;
    this.area = 0;
    this.resetFrame();
  }
  resetFrame() {
    this.frame = new DataView(new ArrayBuffer(3200));
    this.pos = 0;
    this.peak = 0;
  }
  push(block) {
    for (let i = 0; i < block.length; ++i) {
      let width = 16000;
      while (width > 0) {
        const part = Math.min(width, this.left);
        this.area += block[i] * part;
        width -= part;
        this.left -= part;
        if (this.left === 0) {
          const x = Math.max(-1, Math.min(1, this.area / this.rate));
          this.area = 0;
          this.left = this.rate;
          this.peak = Math.max(this.peak, Math.abs(x));
          this.frame.setInt16(this.pos, Math.round(x * (x < 0 ? 32768 : 32767)), true);
          this.pos += 2;
          if (this.pos === 3200) {
            this.emit(this.frame.buffer, this.peak);
            this.resetFrame();
          }
        }
      }
    }
  }
  // Emit the buffered partial 100 ms frame (zero-padded) when capture stops,
  // so up to 99 ms of speech and its peak are not dropped on stop/track end.
  flush() {
    if (this.pos === 0) return;
    while (this.pos < 3200) {
      this.frame.setInt16(this.pos, 0, true);
      this.pos += 2;
    }
    this.emit(this.frame.buffer, this.peak);
    this.resetFrame();
  }
}
