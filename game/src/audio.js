// All sound is synthesized with WebAudio — no audio files. A low two-oscillator engine whose
// pitch follows the speedometer, a noise skid while drifting, and short blips for the countdown,
// lap and finish. Everything is created lazily on the first user gesture and can be muted.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineSub = null;
  let engineGain = null;
  let skidSource = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (ctx !== null) {
      if (ctx.state === 'suspended') void ctx.resume();
      return true;
    }
    const AudioCtor = window.AudioContext ?? window.webkitAudioContext;
    if (AudioCtor === undefined) return false;
    ctx = new AudioCtor();

    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineGain.connect(ctx.destination);
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineSub = ctx.createOscillator();
    engineSub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    engineOsc.connect(engineGain);
    engineSub.connect(subGain);
    subGain.connect(engineGain);
    engineOsc.start();
    engineSub.start();

    // Looping filtered noise, gained up only while the tyres are sliding.
    const noiseLength = ctx.sampleRate;
    const noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i += 1) data[i] = Math.random() * 2 - 1;
    skidSource = ctx.createBufferSource();
    skidSource.buffer = noiseBuffer;
    skidSource.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 900;
    skidFilter.Q.value = 0.8;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSource.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(ctx.destination);
    skidSource.start();
    return true;
  }

  function blip(frequency, seconds, type = 'square', volume = 0.12, when = 0) {
    if (ctx === null || muted) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    const start = ctx.currentTime + when;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + seconds + 0.02);
  }

  return {
    /** Call from any key or pointer handler: browsers only allow sound after a gesture. */
    unlock() {
      ensure();
    },
    /** Per-frame: engine pitch and volume follow speed; the skid follows the drift state. */
    update(speedPercent, drifting, running) {
      if (ctx === null) return;
      const target = muted || !running ? 0 : 0.05 + speedPercent * 0.05;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
      const rpm = 55 + speedPercent * 265;
      engineOsc.frequency.setTargetAtTime(rpm, ctx.currentTime, 0.05);
      engineSub.frequency.setTargetAtTime(rpm / 2, ctx.currentTime, 0.05);
      skidGain.gain.setTargetAtTime(muted || !drifting ? 0 : 0.11, ctx.currentTime, 0.05);
    },
    countBeep(final) {
      blip(final ? 1320 : 660, final ? 0.34 : 0.14, 'square', 0.14);
    },
    lapChime() {
      blip(880, 0.12, 'triangle', 0.14);
      blip(1174, 0.2, 'triangle', 0.14, 0.1);
    },
    finishFanfare() {
      blip(784, 0.14, 'triangle', 0.15);
      blip(988, 0.14, 'triangle', 0.15, 0.13);
      blip(1174, 0.3, 'triangle', 0.16, 0.26);
    },
    scrape() {
      blip(140, 0.09, 'sawtooth', 0.16);
    },
    boostWhoosh() {
      blip(220, 0.28, 'sawtooth', 0.05);
      blip(440, 0.28, 'sawtooth', 0.04, 0.05);
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted: () => muted,
  };
}
