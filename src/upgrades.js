// Upgrades: Nach jeder Welle wählt man eine von drei Karten.
// Waffen-Upgrades schalten Spezialwaffen frei oder verbessern sie,
// die übrigen verändern Werte der Gatling oder der Panzerung.
import { SPECIALS } from './specials.js';

export const UPGRADES = [
  { id: 'rocket', group: 'Waffe', name: 'Panzerfaust', max: 3,
    desc: l => (l === 0 ? 'Taste Q: Rakete mit grosser Sprengwirkung. Knackt Panzer und ganze Trupps.' : '+1 Rakete und schnelleres Nachladen.') },
  { id: 'missile', group: 'Waffe', name: 'Flugabwehr-Lenkrakete', max: 3,
    desc: l => (l === 0 ? 'Taste F: lenkt sich selbst ins Ziel nahe am Fadenkreuz. Ideal gegen Hubschrauber und Jets.' : '+1 Lenkrakete und schnelleres Nachladen.') },
  { id: 'strike', group: 'Waffe', name: 'Artillerieschlag', max: 3,
    desc: l => (l === 0 ? 'Taste E: Granatenhagel auf die Stelle am Boden, auf die du zielst.' : 'Mehr Granaten und kürzere Wartezeit.') },
  { id: 'damage', group: 'Gatling', name: 'Panzerbrechende Munition', max: 4, desc: () => '+25 % Schaden pro Kugel.' },
  { id: 'explosive', group: 'Gatling', name: 'Explosivmunition', max: 3, desc: () => 'Kugeln zerplatzen beim Aufschlag und treffen Gegner daneben.' },
  { id: 'mag', group: 'Gatling', name: 'Grösserer Munitionsgurt', max: 3, desc: () => '+50 % Schuss pro Gurt.' },
  { id: 'reload', group: 'Gatling', name: 'Schnellladevorrichtung', max: 3, desc: () => 'Nachladen 25 % schneller.' },
  { id: 'cooling', group: 'Gatling', name: 'Laufkühlung', max: 3, desc: () => 'Läufe werden 30 % langsamer heiss, weniger Streuung.' },
  { id: 'motor', group: 'Gatling', name: 'Stärkerer Motor', max: 3, desc: () => 'Läufe drehen schneller hoch, +12 % Feuerrate.' },
  { id: 'scope', group: 'Gatling', name: 'Besseres Zielfernrohr', max: 2, desc: () => 'Stärkerer Zoom mit der rechten Maustaste.' },
  { id: 'armor', group: 'Turm', name: 'Panzerplatten', max: 3, desc: () => '+25 maximale Panzerung, sofort ganz aufgefüllt.' },
  { id: 'plating', group: 'Turm', name: 'Reaktivpanzerung', max: 3, desc: () => 'Du nimmst 12 % weniger Schaden.' },
  { id: 'repair', group: 'Turm', name: 'Reparaturtrupp', max: 2, desc: () => 'Panzerung erholt sich früher und doppelt so schnell.' },
  { id: 'heal', group: 'Turm', name: 'Feldreparatur', max: Infinity, desc: () => 'Panzerung sofort vollständig repariert.' },
];

const WEAPON_IDS = Object.keys(SPECIALS);

// Aus den Stufen aller Upgrades die Spielwerte berechnen
export function computeMods(levels) {
  const L = id => levels[id] || 0;
  return {
    damage: 1 + 0.25 * L('damage'),
    explosive: L('explosive'),
    mag: 1 + 0.5 * L('mag'),
    reload: 0.75 ** L('reload'),
    heat: 0.7 ** L('cooling'),
    fireRate: 1 + 0.12 * L('motor'),
    spin: 1 + 0.4 * L('motor'),
    zoom: 2.5 + 1.25 * L('scope'),
    maxHp: 100 + 25 * L('armor'),
    damageTaken: 1 - 0.12 * L('plating'),
    regenRate: 2.5 * (1 + L('repair')),
    regenDelay: 5 - 1.5 * L('repair'),
  };
}

// Drei zufällige Karten. Solange man keine Spezialwaffe hat, ist immer eine dabei.
export function drawChoices(levels) {
  const open = UPGRADES.filter(u => (levels[u.id] || 0) < u.max && u.id !== 'heal');
  const shuffled = open.sort(() => Math.random() - 0.5);
  const picks = shuffled.slice(0, 3);
  const hasWeapon = WEAPON_IDS.some(id => levels[id]);
  if (!hasWeapon && !picks.some(u => WEAPON_IDS.includes(u.id))) {
    picks[0] = shuffled.find(u => WEAPON_IDS.includes(u.id)) || picks[0];
  }
  while (picks.length < 3) picks.push(UPGRADES.find(u => u.id === 'heal'));
  return picks;
}

// Kartenauswahl auf dem Bildschirm, bedienbar mit 1/2/3 oder Klick
export class UpgradePicker {
  constructor(onPick) {
    this.onPick = onPick;
    this.root = document.getElementById('upgrades');
    this.cards = document.getElementById('cards');
    this.choices = null;
    this.cards.addEventListener('click', e => {
      const card = e.target.closest('.card-up');
      if (card) this.pick(Number(card.dataset.i));
    });
  }

  get isOpen() { return !!this.choices; }

  open(levels, waveNumber) {
    this.choices = drawChoices(levels);
    document.getElementById('upgrades-title').textContent = `Welle ${waveNumber} abgewehrt`;
    this.cards.innerHTML = '';
    this.choices.forEach((u, i) => {
      const level = levels[u.id] || 0;
      const el = document.createElement('button');
      el.className = `card-up group-${u.group.toLowerCase()}`;
      el.dataset.i = i;
      el.innerHTML = '<span class="key"></span><span class="group"></span><strong></strong><span class="level"></span><p></p>';
      el.querySelector('.key').textContent = i + 1;
      el.querySelector('.group').textContent = u.group;
      el.querySelector('strong').textContent = u.name;
      el.querySelector('.level').textContent = u.max === Infinity ? '' : level === 0 ? 'Neu' : `Stufe ${level + 1} von ${u.max}`;
      el.querySelector('p').textContent = u.desc(level);
      this.cards.appendChild(el);
    });
    this.root.classList.remove('hidden');
  }

  handleKey(code) {
    if (!this.isOpen) return false;
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[code];
    if (n === undefined) return false;
    this.pick(n);
    return true;
  }

  pick(i) {
    const choice = this.choices?.[i];
    if (!choice) return;
    this.close();
    this.onPick(choice);
  }

  close() {
    this.choices = null;
    this.root.classList.add('hidden');
  }
}
