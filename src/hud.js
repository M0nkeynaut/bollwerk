// Anzeige über dem Spielbild: Punkte, Welle, Panzerung, Munition, Radar,
// Trefferanzeige, Schadensrichtung, Meldungen.
const RADAR_RANGE = 550; // Meter

const BLIP = {
  soldier: { color: '#ffb347', size: 2.2, shape: 'dot' },
  jeep: { color: '#ff7a3d', size: 3.5, shape: 'square' },
  truck: { color: '#ff7a3d', size: 4.2, shape: 'square' },
  tank: { color: '#ff4b3a', size: 5, shape: 'square' },
  heli: { color: '#62d6ff', size: 5, shape: 'tri' },
  plane: { color: '#62d6ff', size: 6, shape: 'tri' },
};

export class Hud {
  constructor() {
    const $ = id => document.getElementById(id);
    this.root = $('hud');
    this.aim = $('aim');
    this.hitmarker = $('hitmarker');
    this.popups = $('popups');
    this.score = $('score');
    this.wave = $('wave');
    this.kills = $('kills');
    this.hpBar = $('hp-bar');
    this.hpText = $('hp-text');
    this.ammo = $('ammo');
    this.ammoBar = $('ammo-bar');
    this.ammoPanel = $('ammo-panel');
    this.heatBar = $('heat-bar');
    this.reloadHint = $('reload-hint');
    this.banner = $('banner');
    this.bannerTitle = $('banner-title');
    this.bannerSub = $('banner-sub');
    this.feed = $('killfeed');
    this.vignette = $('vignette');
    this.indicators = $('indicators');
    this.radar = $('radar');
    this.rctx = this.radar.getContext('2d');
    this.bannerTimer = 0;
    this.hurtLevel = 0;
    this.lastAmmo = -1;
  }

  show(visible) { this.root.classList.toggle('hidden', !visible); }

  setAimPosition(x, y) {
    this.aim.style.left = `${x}px`;
    this.aim.style.top = `${y}px`;
  }

  setStats({ score, wave, kills }) {
    this.score.textContent = score.toLocaleString('de-CH');
    this.wave.textContent = wave;
    this.kills.textContent = kills;
  }

  setHealth(hp) {
    const v = Math.max(0, Math.round(hp));
    this.hpBar.style.width = `${v}%`;
    this.hpText.textContent = v;
    this.hpBar.classList.toggle('low', v <= 30);
    this.root.classList.toggle('critical', v <= 25);
  }

  setWeapon(gun) {
    if (gun.ammo !== this.lastAmmo) {
      this.ammo.textContent = gun.ammo;
      this.lastAmmo = gun.ammo;
    }
    const frac = gun.reloading ? gun.reloadProgress : gun.ammo / gun.magSize;
    this.ammoBar.style.width = `${frac * 100}%`;
    this.ammoPanel.classList.toggle('reloading', gun.reloading);
    this.ammoPanel.classList.toggle('low', !gun.reloading && gun.ammo <= 30);
    this.heatBar.style.width = `${gun.heat * 100}%`;
    this.reloadHint.textContent = gun.reloading ? 'Nachladen …' : gun.ammo <= 30 ? '[R] Nachladen' : '';
  }

  showHit(kill) {
    const el = this.hitmarker;
    el.classList.remove('show', 'kill');
    void el.offsetWidth; // Animation neu starten
    el.classList.add('show');
    if (kill) el.classList.add('kill');
  }

  popup(text) {
    const el = document.createElement('div');
    el.className = 'popup';
    el.textContent = text;
    el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 60)}px`);
    this.popups.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
  }

  killfeed(text, points) {
    const el = document.createElement('div');
    el.className = 'feed-item';
    el.innerHTML = `<span></span><b>+${points}</b>`;
    el.firstChild.textContent = text;
    this.feed.prepend(el);
    while (this.feed.children.length > 6) this.feed.lastChild.remove();
    setTimeout(() => el.classList.add('fade'), 3500);
    setTimeout(() => el.remove(), 4300);
  }

  showBanner(title, sub = '', seconds = 3.5) {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.banner.classList.add('show');
    this.bannerTimer = seconds;
  }

  // angle: Richtung der Gefahr relativ zur Blickrichtung (0 = vorne, im Uhrzeigersinn)
  hurt(angle, amount) {
    this.hurtLevel = Math.min(1, this.hurtLevel + amount / 25);
    const el = document.createElement('div');
    el.className = 'indicator';
    el.style.transform = `rotate(${angle}rad)`;
    this.indicators.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
  }

  update(dt) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
    }
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.2);
    this.vignette.style.opacity = this.hurtLevel;
  }

  clearTransient() {
    this.feed.innerHTML = '';
    this.indicators.innerHTML = '';
    this.popups.innerHTML = '';
    this.banner.classList.remove('show');
    this.hurtLevel = 0;
  }

  drawRadar(enemies, projectiles, yaw, hfov) {
    const ctx = this.rctx, W = this.radar.width, cx = W / 2, cy = W / 2, R = W / 2 - 4;
    ctx.clearRect(0, 0, W, W);

    ctx.fillStyle = 'rgba(12, 16, 14, 0.62)';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // Sichtfeld
    ctx.fillStyle = 'rgba(255, 179, 71, 0.13)';
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, -Math.PI / 2 - hfov / 2, -Math.PI / 2 + hfov / 2);
    ctx.closePath(); ctx.fill();

    ctx.strokeStyle = 'rgba(255, 179, 71, 0.28)';
    ctx.lineWidth = 1;
    for (const f of [1 / 3, 2 / 3, 1]) { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke(); }

    // Himmelsrichtung Norden (-z) dreht mit
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const scale = R / RADAR_RANGE;
    const toRadar = (x, z) => {
      let sx = (x * rx + z * rz) * scale, sy = -(x * fx + z * fz) * scale;
      const len = Math.hypot(sx, sy);
      if (len > R - 3) { sx *= (R - 3) / len; sy *= (R - 3) / len; }
      return [cx + sx, cy + sy];
    };
    const [nx, ny] = toRadar(0, -RADAR_RANGE * 2);
    ctx.fillStyle = 'rgba(255, 179, 71, 0.8)';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + (nx - cx) * 0.9, cy + (ny - cy) * 0.9);

    for (const e of enemies) {
      if (!e.alive) continue;
      const b = BLIP[e.kind];
      const [x, y] = toRadar(e.pos.x, e.pos.z);
      ctx.fillStyle = b.color;
      ctx.beginPath();
      if (b.shape === 'dot') ctx.arc(x, y, b.size, 0, Math.PI * 2);
      else if (b.shape === 'square') ctx.rect(x - b.size / 2, y - b.size / 2, b.size, b.size);
      else { ctx.moveTo(x, y - b.size); ctx.lineTo(x + b.size * 0.8, y + b.size * 0.6); ctx.lineTo(x - b.size * 0.8, y + b.size * 0.6); ctx.closePath(); }
      ctx.fill();
    }
    ctx.fillStyle = '#fff';
    for (const p of projectiles) {
      const [x, y] = toRadar(p.pos.x, p.pos.z);
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }

    ctx.fillStyle = '#ffd9a0';
    ctx.beginPath(); ctx.moveTo(cx, cy - 5); ctx.lineTo(cx + 4, cy + 4); ctx.lineTo(cx - 4, cy + 4); ctx.closePath(); ctx.fill();
  }
}
