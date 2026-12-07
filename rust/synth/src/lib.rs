//! A small polyphonic synthesizer and 16-step sequencer that runs inside an
//! AudioWorklet, on the browser's audio thread.
//!
//! Dependency-free C ABI, like the other modules. Every sample is made here:
//! two band-limited oscillators per voice, a resonant state-variable low-pass
//! filter with its own envelope, an ADSR amp envelope, eight voices, a
//! ping-pong delay and a soft clipper. The sequencer also lives here, so its
//! notes land on the exact sample a step begins rather than whenever a
//! JavaScript timer fires. JavaScript only copies the rendered block out of
//! linear memory into the worklet's output.
//!
//! All memory is allocated up front in `synth_new`, so rendering never grows
//! linear memory and the worklet's views of it stay valid.

const TAU: f32 = 6.283_185_5;
const PI: f32 = 3.141_592_7;

/// Frames per render quantum. Web Audio always asks for 128.
const BLOCK: usize = 128;
const VOICES: usize = 8;
pub const STEPS: usize = 16;
pub const ROWS: usize = 8;
/// Longest delay the buffers hold, in seconds.
const MAX_DELAY: f32 = 1.5;

// Parameter ids, shared with src/lib/playground/synth/params.ts.
const P_WAVE_A: u32 = 0;
const P_WAVE_B: u32 = 1;
const P_DETUNE: u32 = 2;
const P_MIX: u32 = 3;
const P_CUTOFF: u32 = 4;
const P_RESONANCE: u32 = 5;
const P_ENV_AMOUNT: u32 = 6;
const P_ATTACK: u32 = 7;
const P_DECAY: u32 = 8;
const P_SUSTAIN: u32 = 9;
const P_RELEASE: u32 = 10;
const P_DELAY_MIX: u32 = 11;
const P_DELAY_TIME: u32 = 12;
const P_DELAY_FEEDBACK: u32 = 13;
const P_TEMPO: u32 = 14;
const P_VOLUME: u32 = 15;
const P_GATE: u32 = 16;
const P_FILTER_DECAY: u32 = 17;

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Idle,
    Attack,
    Decay,
    Release,
}

#[derive(Clone, Copy)]
struct Voice {
    note: i32,
    /// Phase increments (cycles per sample) of the two oscillators.
    inc_a: f32,
    inc_b: f32,
    phase_a: f32,
    phase_b: f32,
    stage: Stage,
    amp: f32,
    fenv: f32,
    velocity: f32,
    /// Filter integrator state (Simper's trapezoidal SVF).
    ic1: f32,
    ic2: f32,
    /// Samples left before a sequenced note releases; negative while a key
    /// is held, which releases only on note-off.
    gate_left: i64,
    /// When the voice was last started, for stealing the oldest.
    started: u64,
}

impl Voice {
    const IDLE: Voice = Voice {
        note: -1,
        inc_a: 0.0,
        inc_b: 0.0,
        phase_a: 0.0,
        phase_b: 0.0,
        stage: Stage::Idle,
        amp: 0.0,
        fenv: 0.0,
        velocity: 0.0,
        ic1: 0.0,
        ic2: 0.0,
        gate_left: -1,
        started: 0,
    };
}

struct Params {
    wave_a: u32,
    wave_b: u32,
    detune_cents: f32,
    mix: f32,
    cutoff: f32,
    resonance: f32,
    env_amount: f32, // octaves the filter envelope opens the cutoff
    attack: f32,
    decay: f32,
    sustain: f32,
    release: f32,
    delay_mix: f32,
    delay_time: f32,
    delay_feedback: f32,
    tempo: f32,
    volume: f32,
    gate: f32,
    filter_decay: f32,
}

/// Per-sample envelope coefficients, derived from Params whenever they change.
struct Coefs {
    attack_inc: f32,
    decay_k: f32,
    release_k: f32,
    fdecay_k: f32,
    detune_ratio: f32,
}

pub struct Synth {
    sr: f32,
    p: Params,
    c: Coefs,
    voices: [Voice; VOICES],
    clock: u64,

    // Sequencer.
    pattern: [u32; STEPS], // bit r set: row r sounds on this step
    row_note: [i32; ROWS],
    playing: bool,
    step: usize,
    until_step: f64, // samples until the next step begins

    // Smoothed controls, so dragging a slider never clicks or zips.
    cutoff_s: f32,
    delay_s: f32,

    // Ping-pong delay.
    dl: Vec<f32>,
    dr: Vec<f32>,
    dpos: usize,

    out_l: [f32; BLOCK],
    out_r: [f32; BLOCK],
}

fn midi_freq(note: i32) -> f32 {
    440.0 * ((note as f32 - 69.0) / 12.0).exp2()
}

/// Polynomial band-limited step: subtracts the aliasing from a hard edge at
/// phase 0, smearing it over the sample either side.
fn blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let t = t / dt;
        t + t - t * t - 1.0
    } else if t > 1.0 - dt {
        let t = (t - 1.0) / dt;
        t * t + t + t + 1.0
    } else {
        0.0
    }
}

fn osc(wave: u32, p: f32, dt: f32) -> f32 {
    match wave {
        // Saw.
        0 => 2.0 * p - 1.0 - blep(p, dt),
        // Square: one edge at 0, the other at half a cycle.
        1 => {
            let naive = if p < 0.5 { 1.0 } else { -1.0 };
            let q = p + 0.5;
            let q = if q >= 1.0 { q - 1.0 } else { q };
            naive + blep(p, dt) - blep(q, dt)
        }
        // Triangle: its harmonics fall fast enough that the naive one is fine.
        2 => 4.0 * (p - 0.5).abs() - 1.0,
        _ => (TAU * p).sin(),
    }
}

/// Smooth saturation, close to tanh for small inputs, limited to +-1.
fn soft_clip(x: f32) -> f32 {
    let x = x.clamp(-3.0, 3.0);
    (x * (27.0 + x * x) / (27.0 + 9.0 * x * x)).clamp(-1.0, 1.0)
}

fn flush(x: f32) -> f32 {
    // Denormals are slow on some CPUs; nothing audible lives this low.
    if x.abs() < 1e-20 {
        0.0
    } else {
        x
    }
}

impl Synth {
    fn new(sr: f32) -> Synth {
        let p = Params {
            wave_a: 0,
            wave_b: 1,
            detune_cents: 7.0,
            mix: 0.35,
            cutoff: 900.0,
            resonance: 0.55,
            env_amount: 3.0,
            attack: 0.005,
            decay: 0.25,
            sustain: 0.5,
            release: 0.3,
            delay_mix: 0.25,
            delay_time: 0.375,
            delay_feedback: 0.4,
            tempo: 112.0,
            volume: 0.7,
            gate: 0.5,
            filter_decay: 0.22,
        };
        let len = (sr * MAX_DELAY) as usize + 2;
        let mut s = Synth {
            sr,
            c: Coefs {
                attack_inc: 0.0,
                decay_k: 0.0,
                release_k: 0.0,
                fdecay_k: 0.0,
                detune_ratio: 1.0,
            },
            cutoff_s: p.cutoff,
            delay_s: p.delay_time,
            p,
            voices: [Voice::IDLE; VOICES],
            clock: 0,
            pattern: [0; STEPS],
            row_note: [57, 60, 62, 64, 67, 69, 72, 74],
            playing: false,
            step: STEPS - 1,
            until_step: 0.0,
            dl: vec![0.0; len],
            dr: vec![0.0; len],
            dpos: 0,
            out_l: [0.0; BLOCK],
            out_r: [0.0; BLOCK],
        };
        s.update_coefs();
        s
    }

    /// Per-sample multiplier that decays by about 60 dB over `secs`.
    fn decay_coef(&self, secs: f32) -> f32 {
        (-6.9 / (secs.max(0.001) * self.sr)).exp()
    }

    fn update_coefs(&mut self) {
        self.c = Coefs {
            attack_inc: 1.0 / (self.p.attack.max(0.001) * self.sr),
            decay_k: self.decay_coef(self.p.decay),
            release_k: self.decay_coef(self.p.release),
            fdecay_k: self.decay_coef(self.p.filter_decay),
            detune_ratio: (self.p.detune_cents / 1200.0).exp2(),
        };
        for v in self.voices.iter_mut() {
            if v.note >= 0 {
                v.inc_b = v.inc_a * self.c.detune_ratio;
            }
        }
    }

    fn set_param(&mut self, id: u32, x: f32) {
        let p = &mut self.p;
        match id {
            P_WAVE_A => p.wave_a = x as u32,
            P_WAVE_B => p.wave_b = x as u32,
            P_DETUNE => p.detune_cents = x.clamp(0.0, 100.0),
            P_MIX => p.mix = x.clamp(0.0, 1.0),
            P_CUTOFF => p.cutoff = x.clamp(30.0, 16_000.0),
            P_RESONANCE => p.resonance = x.clamp(0.0, 1.0),
            P_ENV_AMOUNT => p.env_amount = x.clamp(0.0, 7.0),
            P_ATTACK => p.attack = x.clamp(0.001, 4.0),
            P_DECAY => p.decay = x.clamp(0.005, 4.0),
            P_SUSTAIN => p.sustain = x.clamp(0.0, 1.0),
            P_RELEASE => p.release = x.clamp(0.005, 6.0),
            P_DELAY_MIX => p.delay_mix = x.clamp(0.0, 1.0),
            P_DELAY_TIME => p.delay_time = x.clamp(0.02, MAX_DELAY - 0.01),
            P_DELAY_FEEDBACK => p.delay_feedback = x.clamp(0.0, 0.92),
            P_TEMPO => p.tempo = x.clamp(30.0, 300.0),
            P_VOLUME => p.volume = x.clamp(0.0, 1.0),
            P_GATE => p.gate = x.clamp(0.05, 1.0),
            P_FILTER_DECAY => p.filter_decay = x.clamp(0.01, 4.0),
            _ => return,
        }
        self.update_coefs();
    }

    fn samples_per_step(&self) -> f64 {
        // Sixteenth notes.
        self.sr as f64 * 60.0 / self.p.tempo as f64 / 4.0
    }

    fn note_on(&mut self, note: i32, velocity: f32, gate: i64) {
        // Retrigger a voice already on this note, else take an idle one, else
        // the quietest releasing one, else the oldest.
        let pick = self
            .voices
            .iter()
            .position(|v| v.note == note && v.stage != Stage::Idle)
            .or_else(|| self.voices.iter().position(|v| v.stage == Stage::Idle))
            .or_else(|| {
                self.voices
                    .iter()
                    .enumerate()
                    .filter(|(_, v)| v.stage == Stage::Release)
                    .min_by(|a, b| a.1.amp.total_cmp(&b.1.amp))
                    .map(|(i, _)| i)
            })
            .unwrap_or_else(|| {
                self.voices
                    .iter()
                    .enumerate()
                    .min_by_key(|(_, v)| v.started)
                    .map(|(i, _)| i)
                    .unwrap_or(0)
            });
        let inc = midi_freq(note) / self.sr;
        let v = &mut self.voices[pick];
        if v.stage == Stage::Idle {
            *v = Voice::IDLE;
        }
        v.note = note;
        v.inc_a = inc;
        v.inc_b = inc * self.c.detune_ratio;
        v.stage = Stage::Attack;
        v.velocity = velocity.clamp(0.0, 1.0);
        v.gate_left = gate;
        v.started = self.clock;
    }

    fn note_off(&mut self, note: i32) {
        for v in self.voices.iter_mut() {
            if v.note == note && v.gate_left < 0 && v.stage != Stage::Idle {
                v.stage = Stage::Release;
            }
        }
    }

    fn set_playing(&mut self, on: bool) {
        if on && !self.playing {
            self.step = STEPS - 1;
            self.until_step = 0.0;
        }
        if !on {
            for v in self.voices.iter_mut() {
                if v.gate_left >= 0 && v.stage != Stage::Idle {
                    v.stage = Stage::Release;
                    v.gate_left = -1;
                }
            }
        }
        self.playing = on;
    }

    fn advance_sequencer(&mut self) {
        if !self.playing {
            return;
        }
        self.until_step -= 1.0;
        if self.until_step > 0.0 {
            return;
        }
        let sps = self.samples_per_step();
        self.until_step += sps;
        self.step = (self.step + 1) % STEPS;
        let mask = self.pattern[self.step];
        let gate = (sps * self.p.gate as f64).max(1.0) as i64;
        for row in 0..ROWS {
            if mask & (1 << row) != 0 {
                // Downbeats a little louder, so the loop has a pulse.
                let vel = if self.step % 4 == 0 { 0.95 } else { 0.75 };
                self.note_on(self.row_note[row], vel, gate);
            }
        }
    }

    fn render(&mut self, frames: usize) {
        let frames = frames.min(BLOCK);
        let sr = self.sr;
        let nyq = 0.45 * sr;
        let k = 2.0 - 1.96 * self.p.resonance; // damping: 2 is none, ~0 rings
        let mix = self.p.mix;
        let len = self.dl.len();

        for i in 0..frames {
            self.advance_sequencer();
            self.clock += 1;

            // One-pole smoothing (~5 ms) on the controls people drag.
            self.cutoff_s += (self.p.cutoff - self.cutoff_s) * 0.004;
            self.delay_s += (self.p.delay_time - self.delay_s) * 0.0004;

            let mut dry = 0.0;
            for v in self.voices.iter_mut() {
                if v.stage == Stage::Idle {
                    continue;
                }

                // Envelopes.
                match v.stage {
                    Stage::Attack => {
                        v.amp += self.c.attack_inc;
                        v.fenv = v.amp;
                        if v.amp >= 1.0 {
                            v.amp = 1.0;
                            v.stage = Stage::Decay;
                        }
                    }
                    Stage::Decay => {
                        v.amp = self.p.sustain + (v.amp - self.p.sustain) * self.c.decay_k;
                        v.fenv *= self.c.fdecay_k;
                    }
                    Stage::Release => {
                        v.amp *= self.c.release_k;
                        v.fenv *= self.c.fdecay_k;
                        if v.amp < 1e-4 {
                            *v = Voice::IDLE;
                            continue;
                        }
                    }
                    Stage::Idle => {}
                }
                if v.gate_left > 0 {
                    v.gate_left -= 1;
                    if v.gate_left == 0 {
                        v.stage = Stage::Release;
                        v.gate_left = -1;
                    }
                }

                // Oscillators.
                let a = osc(self.p.wave_a, v.phase_a, v.inc_a);
                let b = osc(self.p.wave_b, v.phase_b, v.inc_b);
                v.phase_a += v.inc_a;
                if v.phase_a >= 1.0 {
                    v.phase_a -= 1.0;
                }
                v.phase_b += v.inc_b;
                if v.phase_b >= 1.0 {
                    v.phase_b -= 1.0;
                }
                let x = a * (1.0 - mix) + b * mix;

                // Filter: Andrew Simper's trapezoidal state-variable low-pass.
                let fc = (self.cutoff_s * (self.p.env_amount * v.fenv).exp2()).clamp(20.0, nyq);
                let g = (PI * fc / sr).tan();
                let a1 = 1.0 / (1.0 + g * (g + k));
                let a2 = g * a1;
                let a3 = g * a2;
                let v3 = x - v.ic2;
                let v1 = a1 * v.ic1 + a2 * v3;
                let v2 = v.ic2 + a2 * v.ic1 + a3 * v3;
                v.ic1 = flush(2.0 * v1 - v.ic1);
                v.ic2 = flush(2.0 * v2 - v.ic2);

                dry += v2 * v.amp * v.velocity;
            }
            let dry = soft_clip(dry * 0.9);

            // Ping-pong delay with a linearly interpolated read.
            let d = (self.delay_s * sr).clamp(1.0, (len - 2) as f32);
            let read = self.dpos as f32 - d + len as f32;
            let r0 = read as usize % len;
            let r1 = (r0 + 1) % len;
            let frac = read.fract();
            let tl = self.dl[r0] + (self.dl[r1] - self.dl[r0]) * frac;
            let tr = self.dr[r0] + (self.dr[r1] - self.dr[r0]) * frac;
            let fb = self.p.delay_feedback;
            self.dl[self.dpos] = flush(dry + tr * fb);
            self.dr[self.dpos] = flush(tl * fb);
            self.dpos = (self.dpos + 1) % len;

            let wet = self.p.delay_mix;
            let vol = self.p.volume;
            self.out_l[i] = soft_clip((dry + tl * wet) * vol);
            self.out_r[i] = soft_clip((dry + tr * wet) * vol);
        }
    }
}

// ---- C ABI -----------------------------------------------------------------

#[no_mangle]
pub extern "C" fn synth_new(sample_rate: f32) -> *mut Synth {
    Box::into_raw(Box::new(Synth::new(sample_rate)))
}

/// # Safety
/// `s` must come from `synth_new` and not have been freed.
#[no_mangle]
pub unsafe extern "C" fn synth_free(s: *mut Synth) {
    drop(Box::from_raw(s));
}

/// Renders `frames` (at most 128) into the output buffers.
#[no_mangle]
pub extern "C" fn synth_render(s: &mut Synth, frames: u32) {
    s.render(frames as usize);
}

#[no_mangle]
pub extern "C" fn synth_out_l(s: &mut Synth) -> *const f32 {
    s.out_l.as_ptr()
}

#[no_mangle]
pub extern "C" fn synth_out_r(s: &mut Synth) -> *const f32 {
    s.out_r.as_ptr()
}

#[no_mangle]
pub extern "C" fn synth_set_param(s: &mut Synth, id: u32, value: f32) {
    s.set_param(id, value);
}

#[no_mangle]
pub extern "C" fn synth_note_on(s: &mut Synth, note: i32, velocity: f32) {
    s.note_on(note, velocity, -1);
}

#[no_mangle]
pub extern "C" fn synth_note_off(s: &mut Synth, note: i32) {
    s.note_off(note);
}

/// Sets which rows sound on `step`, one bit per row.
#[no_mangle]
pub extern "C" fn synth_set_step(s: &mut Synth, step: u32, mask: u32) {
    if let Some(m) = s.pattern.get_mut(step as usize) {
        *m = mask;
    }
}

/// Sets the MIDI note a sequencer row plays.
#[no_mangle]
pub extern "C" fn synth_set_row_note(s: &mut Synth, row: u32, note: i32) {
    if let Some(n) = s.row_note.get_mut(row as usize) {
        *n = note;
    }
}

#[no_mangle]
pub extern "C" fn synth_set_playing(s: &mut Synth, on: u32) {
    s.set_playing(on != 0);
}

/// The step now sounding, or -1 while the sequencer is stopped.
#[no_mangle]
pub extern "C" fn synth_current_step(s: &Synth) -> i32 {
    if s.playing {
        s.step as i32
    } else {
        -1
    }
}

/// How many voices are sounding.
#[no_mangle]
pub extern "C" fn synth_active_voices(s: &Synth) -> u32 {
    s.voices.iter().filter(|v| v.stage != Stage::Idle).count() as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn peak(s: &mut Synth, blocks: usize) -> f32 {
        let mut m: f32 = 0.0;
        for _ in 0..blocks {
            s.render(BLOCK);
            for i in 0..BLOCK {
                m = m.max(s.out_l[i].abs()).max(s.out_r[i].abs());
                assert!(s.out_l[i].is_finite() && s.out_r[i].is_finite());
            }
        }
        m
    }

    #[test]
    fn silent_until_played() {
        let mut s = Synth::new(48_000.0);
        assert_eq!(peak(&mut s, 50), 0.0);
    }

    #[test]
    fn note_sounds_then_releases() {
        let mut s = Synth::new(48_000.0);
        s.note_on(60, 1.0, -1);
        assert!(peak(&mut s, 40) > 0.05);
        s.note_off(60);
        s.set_param(P_DELAY_MIX, 0.0);
        peak(&mut s, 800);
        assert_eq!(synth_active_voices(&s), 0);
    }

    #[test]
    fn sequencer_steps_on_time() {
        let mut s = Synth::new(48_000.0);
        s.set_param(P_TEMPO, 120.0); // 6000 samples per step
        s.pattern[0] = 1;
        s.pattern[1] = 0b1000_0001;
        s.set_playing(true);
        s.render(1);
        assert_eq!(synth_current_step(&s), 0);
        assert_eq!(synth_active_voices(&s), 1);
        for _ in 0..6000 {
            s.render(1);
        }
        assert_eq!(synth_current_step(&s), 1);
        assert!(synth_active_voices(&s) >= 2);
    }

    #[test]
    fn stays_bounded_with_everything_up() {
        let mut s = Synth::new(44_100.0);
        s.set_param(P_RESONANCE, 1.0);
        s.set_param(P_DELAY_FEEDBACK, 1.0);
        s.set_param(P_DELAY_MIX, 1.0);
        s.set_param(P_VOLUME, 1.0);
        for n in 0..VOICES as i32 + 2 {
            s.note_on(40 + n * 5, 1.0, -1);
        }
        assert!(peak(&mut s, 2000) <= 1.0);
    }
}
