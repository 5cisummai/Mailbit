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
        volume.gain.value = 0.28;
        source.buffer = buffer;
        source.connect(volume).connect(context.destination);
        source.onended = () => {
          source.disconnect();
          volume.disconnect();
        };
        source.start();
    }).catch(() => {});
  } catch {
    // Audio is optional feedback.
  }
}
