/** Records the microphone and hands over 16-bit mono WAV at 16 kHz, the only format the server takes. */

const RATE = 16_000;

/** Browsers offer the microphone only on https and on localhost. */
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && "MediaRecorder" in window;

export type Recording = {
  /** Ends the recording and answers with it. */
  stop: () => Promise<Blob>;
  /** Ends it and throws it away. */
  cancel: () => void;
};

export async function record(maxSeconds: number): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => parts.push(event.data);
  const ended = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  const end = () => {
    if (recorder.state !== "inactive") recorder.stop();
    for (const track of stream.getTracks()) track.stop(); // turns off the browser's recording sign
  };
  recorder.start();
  return {
    stop: async () => {
      end();
      await ended;
      return toWav(await samplesOf(new Blob(parts)), maxSeconds);
    },
    cancel: end,
  };
}

/** Decoding for a 16 kHz context also resamples to 16 kHz. */
async function samplesOf(recording: Blob): Promise<Float32Array> {
  const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await recording.arrayBuffer());
  const mixed = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    decoded.getChannelData(channel).forEach((sample, index) => {
      mixed[index] += sample / decoded.numberOfChannels;
    });
  }
  return mixed;
}

export function toWav(samples: Float32Array, maxSeconds: number): Blob {
  const kept = samples.subarray(0, maxSeconds * RATE);
  const view = new DataView(new ArrayBuffer(44 + kept.length * 2));
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + kept.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // plain samples
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, kept.length * 2, true);
  kept.forEach((sample, index) => {
    view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  });
  return new Blob([view], { type: "audio/wav" });
}
