// Baut das Spiel zu einer einzigen Datei: dist/bollwerk.html (und dieselbe Datei als docs/index.html)
// (Three.js und der ganze Spielcode stecken darin, es braucht kein Internet.)
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  write: false,
  legalComments: 'none',
  loader: { '.glb': 'binary' }, // Modelle als Bytes direkt in die Datei
});

const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const template = await readFile('src/index.html', 'utf8');
// Ersetzung als Funktion, damit "$" im Code nicht als Muster gelesen wird
const html = template.replace('<!--SCRIPT-->', () => `<script>\n${js}\n</script>`);

// dist/ zum Herunterladen, docs/ für GitHub Pages
await mkdir('dist', { recursive: true });
await mkdir('docs', { recursive: true });
await writeFile('dist/bollwerk.html', html);
await writeFile('docs/index.html', html);
console.log(`dist/bollwerk.html und docs/index.html geschrieben (${(html.length / 1024).toFixed(0)} KB)`);
