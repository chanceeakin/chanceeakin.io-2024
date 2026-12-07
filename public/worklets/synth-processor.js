// AudioWorklet processor for the playground synth. It runs on the audio thread
// and hosts rust/synth (public/wasm/synth.wasm), which makes every sample.
//
// Worklet scopes have no fetch, so the page fetches the module's bytes and
// hands them over in processorOptions; compiling a module synchronously is
// allowed here because this is not the main thread.
//
// Messages from the page (see src/lib/playground/synth/engine.ts):
//   { type: "param", id, value }    { type: "noteOn", note, velocity }
//   { type: "noteOff", note }       { type: "step", step, mask }
//   { type: "rowNote", row, note }  { type: "playing", on }
// Messages to the page: { type: "step", step, voices } when either changes.
class SynthProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { bytes } = options.processorOptions;
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
    this.wasm = instance.exports;
    this.synth = this.wasm.synth_new(sampleRate);
    this.lastStep = -2;
    this.lastVoices = -1;
    this.port.onmessage = (ev) => this.receive(ev.data);
    this.bindViews();
  }

  // Rendering never grows memory, so these views stay valid; rebind anyway if
  // the buffer is ever replaced.
  bindViews() {
    const { memory, synth_out_l, synth_out_r } = this.wasm;
    this.buffer = memory.buffer;
    this.left = new Float32Array(this.buffer, synth_out_l(this.synth), 128);
    this.right = new Float32Array(this.buffer, synth_out_r(this.synth), 128);
  }

  receive(msg) {
    const w = this.wasm;
    const s = this.synth;
    switch (msg.type) {
      case "param":
        w.synth_set_param(s, msg.id, msg.value);
        break;
      case "noteOn":
        w.synth_note_on(s, msg.note, msg.velocity);
        break;
      case "noteOff":
        w.synth_note_off(s, msg.note);
        break;
      case "step":
        w.synth_set_step(s, msg.step, msg.mask);
        break;
      case "rowNote":
        w.synth_set_row_note(s, msg.row, msg.note);
        break;
      case "playing":
        w.synth_set_playing(s, msg.on ? 1 : 0);
        break;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const frames = out[0].length;
    this.wasm.synth_render(this.synth, frames);
    if (this.wasm.memory.buffer !== this.buffer) this.bindViews();
    out[0].set(frames === 128 ? this.left : this.left.subarray(0, frames));
    if (out[1]) out[1].set(frames === 128 ? this.right : this.right.subarray(0, frames));

    const step = this.wasm.synth_current_step(this.synth);
    const voices = this.wasm.synth_active_voices(this.synth);
    if (step !== this.lastStep || voices !== this.lastVoices) {
      this.lastStep = step;
      this.lastVoices = voices;
      this.port.postMessage({ type: "step", step, voices });
    }
    return true;
  }
}

registerProcessor("rust-synth", SynthProcessor);
