// Alle Geräusche werden live mit der Web Audio API erzeugt. Es gibt keine Sounddateien.
// Entfernte Geräusche kommen leiser und mit Schallverzögerung (340 m/s) an.
const SPEED_OF_SOUND = 340;

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Muss nach einem Klick aufgerufen werden (Browser-Vorgabe)
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(this.ctx.destination);

    // 3 Sekunden Rauschen als Rohmaterial für Schüsse und Explosionen
    const len = this.ctx.sampleRate * 3;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Dauerton des Gatling-Motors, Lautstärke und Tonhöhe folgen der Drehzahl
    this.motorOsc = this.ctx.createOscillator();
    this.motorOsc.type = 'sawtooth';
    this.motorOsc.frequency.value = 40;
    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorOsc.connect(this.filter('lowpass', 900)).connect(this.motorGain).connect(this.master);
    this.motorOsc.start();
  }

  setMotor(spin) {
    if (!this.ctx) return;
    const t = this.now;
    this.motorOsc.frequency.setTargetAtTime(45 + spin * 260, t, 0.05);
    this.motorGain.gain.setTargetAtTime(spin * 0.09, t, 0.05);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  get now() { return this.ctx.currentTime; }

  // --- Bausteine -------------------------------------------------------------
  noise(t, dur) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.start(t, Math.random() * (3 - dur - 0.01), dur);
    return src;
  }

  filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  envelope(t, peak, attack, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  tone(t, type, f0, f1, dur, vol) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(this.envelope(t, vol, 0.003, dur)).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  distant(dist) {
    return { t: this.now + dist / SPEED_OF_SOUND, vol: 1 / (1 + dist / 70) };
  }

  // --- Geräusche -------------------------------------------------------------
  gunshot() {
    if (!this.ctx) return;
    const t = this.now;
    const lp = this.filter('lowpass', 6000);
    lp.frequency.setValueAtTime(6000, t);
    lp.frequency.exponentialRampToValueAtTime(350, t + 0.16);
    this.noise(t, 0.3).connect(lp).connect(this.envelope(t, 0.9, 0.002, 0.2)).connect(this.master);
    this.noise(t, 0.05).connect(this.filter('highpass', 2500)).connect(this.envelope(t, 0.35, 0.001, 0.03)).connect(this.master);
    this.tone(t, 'sine', 150, 38, 0.14, 0.9);
  }

  // kürzer und leichter als ein einzelner MG-Schuss, weil sehr viele kommen
  gatlingShot() {
    if (!this.ctx) return;
    const t = this.now;
    const lp = this.filter('lowpass', 4500);
    lp.frequency.setValueAtTime(4500, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + 0.07);
    this.noise(t, 0.12).connect(lp).connect(this.envelope(t, 0.7, 0.002, 0.08)).connect(this.master);
    this.tone(t, 'sine', 130, 45, 0.07, 0.55);
  }

  playerRocket() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.4).connect(this.filter('lowpass', 900)).connect(this.envelope(t, 1.1, 0.005, 0.35)).connect(this.master);
    const bp = this.filter('bandpass', 700, 1);
    bp.frequency.setValueAtTime(1500, t);
    bp.frequency.exponentialRampToValueAtTime(400, t + 1.2);
    this.noise(t, 1.3).connect(bp).connect(this.envelope(t, 0.6, 0.02, 1.2)).connect(this.master);
  }

  whistle(delay) {
    if (!this.ctx) return;
    const t = this.now + Math.max(0, delay - 1.1);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1700, t);
    o.frequency.exponentialRampToValueAtTime(500, t + 1.1);
    o.connect(this.envelope(t, 0.07, 0.2, 0.9)).connect(this.master);
    o.start(t);
    o.stop(t + 1.2);
  }

  radio() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.25).connect(this.filter('bandpass', 1800, 2)).connect(this.envelope(t, 0.25, 0.01, 0.2)).connect(this.master);
    this.tone(t + 0.05, 'square', 1000, 1000, 0.08, 0.06);
  }

  explosion(dist, size = 1) {
    if (!this.ctx) return;
    const { t, vol } = this.distant(dist);
    const v = Math.min(1.3, vol * size * 1.6);
    const lp = this.filter('lowpass', 1200);
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + 2);
    this.noise(t, 2.6).connect(lp).connect(this.envelope(t, v, 0.008, 2.2)).connect(this.master);
    this.tone(t, 'sine', 70, 22, 1.0, v);
  }

  cannon(dist) {
    if (!this.ctx) return;
    const { t, vol } = this.distant(dist);
    this.noise(t, 1.2).connect(this.filter('lowpass', 700)).connect(this.envelope(t, vol * 1.2, 0.005, 1)).connect(this.master);
    this.tone(t, 'sine', 90, 30, 0.5, vol);
  }

  enemyShot(dist) {
    if (!this.ctx) return;
    const { t, vol } = this.distant(dist);
    this.noise(t, 0.12).connect(this.filter('bandpass', 1400, 0.7)).connect(this.envelope(t, vol * 0.5, 0.001, 0.09)).connect(this.master);
  }

  rocket(dist) {
    if (!this.ctx) return;
    const { t, vol } = this.distant(dist);
    const bp = this.filter('bandpass', 600, 1.2);
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(1600, t + 0.8);
    this.noise(t, 1.1).connect(bp).connect(this.envelope(t, vol * 0.9, 0.05, 0.9)).connect(this.master);
  }

  jet(dist) {
    if (!this.ctx) return;
    const t = this.now, vol = 1 / (1 + dist / 150);
    const bp = this.filter('bandpass', 400, 0.8);
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(1800, t + 1.4);
    bp.frequency.exponentialRampToValueAtTime(250, t + 2.8);
    this.noise(t, 2.9).connect(bp).connect(this.envelope(t, vol * 1.2, 1.2, 1.6)).connect(this.master);
  }

  click(t, freq = 2500, vol = 0.35) {
    this.noise(t, 0.04).connect(this.filter('bandpass', freq, 6)).connect(this.envelope(t, vol, 0.001, 0.035)).connect(this.master);
    this.tone(t, 'square', freq / 4, freq / 6, 0.03, vol * 0.15);
  }

  reload() {
    if (!this.ctx) return;
    const t = this.now;
    this.click(t + 0.1, 2200);           // Deckel auf
    this.click(t + 0.65, 900, 0.5);      // alter Kasten raus
    this.click(t + 1.45, 1100, 0.5);     // neuer Kasten rein
    this.click(t + 1.75, 3000);          // Gurt einlegen
    this.click(t + 2.15, 1800, 0.45);    // Spannhebel
    this.click(t + 2.3, 2600, 0.45);
  }

  empty() { if (this.ctx) this.click(this.now, 3200, 0.4); }

  hit() { if (this.ctx) this.tone(this.now, 'triangle', 1900, 1500, 0.04, 0.12); }

  kill() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(t, 'triangle', 1200, 1100, 0.06, 0.18);
    this.tone(t + 0.06, 'triangle', 1800, 1700, 0.08, 0.18);
  }

  hurt() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.3).connect(this.filter('lowpass', 400)).connect(this.envelope(t, 0.8, 0.005, 0.25)).connect(this.master);
    this.click(t, 4000, 0.3);
  }

  siren() {
    if (!this.ctx) return;
    const t = this.now;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(300, t);
    o.frequency.linearRampToValueAtTime(520, t + 0.9);
    o.frequency.linearRampToValueAtTime(300, t + 1.8);
    o.connect(this.filter('lowpass', 1200)).connect(this.envelope(t, 0.12, 0.3, 1.5)).connect(this.master);
    o.start(t);
    o.stop(t + 1.9);
  }
}
