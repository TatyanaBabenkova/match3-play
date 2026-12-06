"use strict";

const feedback = (() => {
  const sound = document.querySelector("#sound");
  const vibration = document.querySelector("#vibration");
  const Audio = window.AudioContext || window.webkitAudioContext;
  const canVibrate = typeof navigator.vibrate === "function";
  let audio, noise;
  for (const control of [sound, vibration]) {
    try { control.checked = localStorage.getItem("match3." + control.id) !== "off"; } catch {}
    control.addEventListener("change", () => {
      try { localStorage.setItem("match3." + control.id, control.checked ? "on" : "off"); } catch {}
      if (control === sound && control.checked) unlock();
      if (control === vibration && canVibrate) navigator.vibrate(control.checked ? 12 : 0);
    });
  }
  vibration.closest("label").hidden = !canVibrate;
  sound.closest("label").hidden = !Audio;

  function unlock() {
    if (!sound.checked || !Audio) return;
    try {
      if (!audio) {
        audio = new Audio();
        noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * .24), audio.sampleRate);
        const samples = noise.getChannelData(0);
        const grain = crypto.getRandomValues(new Uint8Array(samples.length));
        for (let i = 0; i < samples.length; i++) samples[i] = grain[i] / 127.5 - 1;
      }
      if (audio.state !== "running") audio.resume().catch(() => {});
    } catch { /* Gameplay also works with device audio disabled. */ }
  }
  // Touch activation is granted on pointerup on mobile browsers.
  for (const event of ["pointerup", "keydown", "click"]) {
    document.addEventListener(event, unlock, { capture: true, passive: true });
  }

  function voice(source, output, time, duration, volume, attack) {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    output.connect(gain);
    gain.connect(audio.destination);
    source.onended = () => {
      source.disconnect();
      if (output !== source) output.disconnect();
      gain.disconnect();
    };
    source.start(time);
    source.stop(time + duration);
  }
  function tone(time, duration, startHz, endHz, volume, attack = .008) {
    const osc = audio.createOscillator();
    osc.frequency.setValueAtTime(startHz, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + duration);
    voice(osc, osc, time, duration, volume, attack);
  }
  function rustle(time, duration, frequency, volume) {
    const source = audio.createBufferSource();
    source.buffer = noise;
    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = .8;
    source.connect(filter);
    voice(source, filter, time, duration, volume, .005);
  }
  function play(kind, cascade = 0, duration = 1) {
    if (document.hidden) return;
    if (canVibrate && vibration.checked) {
      navigator.vibrate(kind === "train" ? [15, 45, 12] : kind === "parcel" ? 16 : 9);
    }
    if (!sound.checked || audio?.state !== "running") return;
    const time = audio.currentTime + .008;
    if (kind === "train") {
      tone(time, .26, 655, 785, .075, .045);
      tone(time + .035, .24, 940, 1110, .027, .04);
      for (let step = .05; step < duration - .09; step += .20) {
        rustle(time + step, .06, 860, .18);
        rustle(time + step + .073, .045, 1300, .13);
      }
    } else if (kind === "ticket") {
      tone(time, .20, 740, 780, .07, .018);
      tone(time + .12, .26, 990, 1040, .055, .025);
    } else if (kind === "parcel") {
      rustle(time, .10, 2500, .22);
      rustle(time + .065, .14, 1550, .18);
      tone(time + .12, .18, 780, 970, .09);
    } else {
      const pitch = 1 + .11 * Math.min(cascade, 4);
      tone(time, .12, 750 * pitch, 275 * pitch, .17);
      tone(time + .045, .13, 930 * pitch, 540 * pitch, .10);
    }
  }
  return { play };
})();
