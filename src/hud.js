import * as THREE from 'three';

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
    this.scope = $('scope');
    this.marks = $('marks');
    this.mctx = this.marks.getContext('2d');
    this.range = $('range');
    this.specials = $('specials');
    this.msg = $('message');
    this.msgTimer = 0;
    this.resize();
    this.bannerTimer = 0;
    this.hurtLevel = 0;
    this.lastAmmo = -1;
  }

  show(visible) { this.root.classList.toggle('hidden', !visible); }

  setAimPosition(x, y) {
    this.aim.style.left = `${x}px`;
    this.aim.style.top = `${y}px`;
    this.scope.style.setProperty('--x', `${x}px`);
    this.scope.style.setProperty('--y', `${y}px`);
  }

  setStats({ score, wave, kills }) {
    this.score.textContent = score.toLocaleString('de-CH');
    this.wave.textContent = wave;
    this.kills.textContent = kills;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.marks.width = Math.round(innerWidth * dpr);
    this.marks.height = Math.round(innerHeight * dpr);
    this.mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setHealth(hp, max) {
    const v = Math.max(0, Math.round(hp));
    const frac = v / max;
    this.hpBar.style.width = `${frac * 100}%`;
    this.hpText.textContent = v;
    this.hpBar.classList.toggle('low', frac <= 0.3);
    this.root.classList.toggle('critical', frac <= 0.25);
  }

  message(text) {
    this.msg.textContent = text;
    this.msg.classList.add('show');
    this.msgTimer = 1.8;
  }

  // Zielfernrohr: zoom 0..1, distance in Metern oder null
  setScope(zoom, distance) {
    this.scope.style.opacity = zoom;
    this.range.textContent = zoom > 0.5 ? (distance ? `${Math.round(distance)} m` : '– – –') : '';
  }

  // Leiste der Spezialwaffen; specials ist die Specials-Instanz, defs die Beschreibung (SPECIALS)
  setSpecials(specials, defs) {
    const html = Object.entries(specials.slots).filter(([, s]) => s.level).map(([id, s]) => {
      const max = specials.maxCharges(id);
      const pips = Array.from({ length: max }, (_, i) => `<i class="${i < s.charges ? 'on' : ''}"></i>`).join('');
      const progress = s.charges < max ? s.timer / specials.rechargeTime(id) : 1;
      return `<div class="slot ${s.charges ? 'ready' : ''}"><kbd>${defs[id].key}</kbd><div><span>${defs[id].name}</span>`
        + `<div class="pips">${pips}</div><div class="bar"><div style="width:${progress * 100}%"></div></div></div></div>`;
    }).join('');
    if (html !== this.lastSpecials) {
      this.specials.innerHTML = html;
      this.lastSpecials = html;
    }
  }

  // Markierungen über den Gegnern, bei angeschlagenen Fahrzeugen mit Lebensbalken
  drawMarkers(enemies, camera) {
    const ctx = this.mctx, W = innerWidth, H = innerHeight;
    ctx.clearRect(0, 0, W, H);
    const v = new THREE.Vector3();
    for (const e of enemies) {
      if (!e.alive) continue;
      v.copy(e.pos);
      v.y += (e.air ? 3 : e.kind === 'soldier' ? 2.3 : 3.2) * e.scale;
      const dist = v.distanceTo(camera.position);
      v.project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H - 6;
      const s = e.kind === 'soldier' ? 5 : 7;
      ctx.globalAlpha = dist < 40 ? 0.35 : 0.9;
      ctx.fillStyle = e.air ? '#62d6ff' : '#ff5a3c';
      ctx.beginPath();
      ctx.moveTo(x - s, y - s * 1.3); ctx.lineTo(x + s, y - s * 1.3); ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
      if (e.kind !== 'soldier' && e.hp < e.maxHp) {
        const w = 34, frac = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x - w / 2 - 1, y - s * 1.3 - 9, w + 2, 5);
        ctx.fillStyle = frac > 0.35 ? '#ffb347' : '#ff4b3a';
        ctx.fillRect(x - w / 2, y - s * 1.3 - 8, w * frac, 3);
      }
    }
    ctx.globalAlpha = 1;
  }

  clearMarkers() { this.mctx.clearRect(0, 0, innerWidth, innerHeight); }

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

  hideBanner() {
    this.banner.classList.remove('show');
    this.bannerTimer = 0;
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
    if (this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) this.msg.classList.remove('show');
    }
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.2);
    this.vignette.style.opacity = this.hurtLevel;
  }

  clearTransient() {
    this.feed.innerHTML = '';
    this.indicators.innerHTML = '';
    this.popups.innerHTML = '';
    this.banner.classList.remove('show');
    this.msg.classList.remove('show');
    this.specials.innerHTML = '';
    this.lastSpecials = '';
    this.clearMarkers();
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
