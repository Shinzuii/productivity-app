'use strict';
/* =========================================================
   ALERTS: sound and notifications when a timer ends.
   The sound is generated in code, so there are no audio files.
   ========================================================= */
let audio = null;

// Browsers only allow sound after you have clicked or pressed a key
function unlockAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  audio ??= new AudioContextClass();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
}
document.addEventListener('pointerdown', unlockAudio);
document.addEventListener('keydown', unlockAudio);

// Three rising "8-bit" beeps
function playChime() {
  if (!audio || audio.state !== 'running') return;
  [660, 880, 1320].forEach((frequency, i) => {
    const start = audio.currentTime + i * 0.18;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = 'square';
    tone.frequency.value = frequency;
    volume.gain.value = 0.08;
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.15);
  });
}

async function showSystemNotification(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = { body, icon: 'icon-192.png', tag: 'bossfight' };
  // Phones need the service worker; opening the file directly needs the plain way
  try {
    const worker = await navigator.serviceWorker?.getRegistration();
    if (worker) { await worker.showNotification(title, options); return; }
  } catch { /* fall through */ }
  try { new Notification(title, options); } catch { /* not supported here */ }
}
