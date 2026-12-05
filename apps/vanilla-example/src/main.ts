import { play, presets, armAutoUnlock, setAudioSession, type Sound } from "sonics";
import { feel } from "sonics/haptics";

// Unlock audio on the first real gesture, so the first sound is not the one that pays for it.
armAutoUnlock();
// This page's only audio is UI sound: on an iPhone, mix with the user's music and obey the
// silent switch. A no-op everywhere the Audio Session API does not exist.
setAudioSession("ambient");

const box = document.getElementById("presets")!;
(Object.keys(presets) as Array<keyof typeof presets>).forEach((name) => {
  const b = document.createElement("button");
  b.textContent = name;
  // the sound and the haptic that belongs to it — on a desktop, just the sound
  b.onclick = () => feel(name);
  box.appendChild(b);
});

const doorbell: Sound = {
  volume: 0.9,
  ticks: [
    { at: 0, gain: 0.5, freq: 2637, q: 8, decay: 0.006, tail: 0.9 },
    { at: 0.09, gain: 0.55, freq: 3520, q: 8, decay: 0.008, tail: 0.9 },
  ],
};
document.getElementById("custom")!.onclick = () => play(doorbell);

// A wrong name never breaks the button: it warns once in the console and stays silent.
document.getElementById("typo")!.onclick = () => play("sucess");
