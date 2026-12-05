import { base } from "$app/paths";

let audioContext: AudioContext | undefined;
let swoosh: Promise<AudioBuffer | undefined> | undefined;

export function playSendSound() {
  if (!window.AudioContext) return;
  try {
    const context = audioContext ??= new AudioContext();
    const resume = context.resume();
    swoosh ??= fetch(`${base}/send-swoosh.mp3`)
      .then((response) => response.arrayBuffer())
      .then((bytes) => context.decodeAudioData(bytes))
      .catch(() => {
        swoosh = undefined;
        return undefined;
      });
    void Promise.all([swoosh, resume]).then(([buffer]) => {
      if (!buffer || context.state !== "running") return;
      const source = context.createBufferSource();
      const volume = context.createGain();
      const start = context.currentTime;
      const leadIn = 0.38;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.20, start + 0.008);
      // The sample has reverb baked in. Fade its tail without cutting off the attack.
      volume.gain.setValueAtTime(0.20, start + 0.28);
      volume.gain.linearRampToValueAtTime(0, start + 0.78);
      source.buffer = buffer;
      source.playbackRate.value = 1.25;
      source.connect(volume).connect(context.destination);
      source.onended = () => {
        source.disconnect();
        volume.disconnect();
      };
      source.start(start, leadIn);
      source.stop(start + 0.78);
    }).catch(() => {});
  } catch {
    // Audio is optional feedback.
  }
}
