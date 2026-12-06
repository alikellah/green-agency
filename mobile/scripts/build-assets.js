/**
 * Génère les assets de marque à partir des SVG fournis (frontend/public/logo-*.svg) :
 *  - src/assets/logos.ts : SVG avec fills INLINE (react-native-svg ignore les classes CSS <style>,
 *    ce qui rendait tout le logo noir — le vert « green » disparaissait)
 *  - assets/*.png : icône d'app, splash, icônes adaptatives Android
 *
 * Usage : node scripts/build-assets.js
 */
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const root = path.resolve(__dirname, '..');
const pub = path.resolve(root, '..', 'frontend', 'public');

function inline(svgPath) {
  let svg = fs.readFileSync(svgPath, 'utf8');
  const fills = {};
  svg.replace(/\.(st\d+)\s*\{\s*fill:\s*(#[0-9a-fA-F]{3,8})\s*;?\s*\}/g, (_, cls, color) => { fills[cls] = color; return ''; });
  svg = svg.replace(/<style[\s\S]*?<\/style>/g, '');
  svg = svg.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  svg = svg.replace(/class="(st\d+)"/g, (_, cls) => `fill="${fills[cls] || '#000000'}"`);
  svg = svg.replace(/style="enable-background:[^"]*"/g, '').replace(/\s+/g, ' ').trim();
  return svg;
}

const forLight = inline(path.join(pub, 'logo-black-green.svg'));
const forDark = inline(path.join(pub, 'logo-white-green.svg'));

fs.mkdirSync(path.join(root, 'src', 'assets'), { recursive: true });
fs.writeFileSync(
  path.join(root, 'src', 'assets', 'logos.ts'),
  `// ⚠️ Fichier généré par scripts/build-assets.js — ne pas modifier à la main.
export const LOGO_FOR_LIGHT_BG = ${JSON.stringify(forLight)};
export const LOGO_FOR_DARK_BG = ${JSON.stringify(forDark)};
export const LOGO_RATIO = 141.7 / 56.7;
`,
);

/** Dessine le logo (viewBox 141.7×56.7) centré dans un carré `size`, occupant `fraction` de la largeur. */
function square(size, logoSvg, { fraction, background }) {
  const inner = logoSvg.replace(/<svg[^>]*>/, '').replace('</svg>', '');
  const w = size * fraction;
  const scale = w / 141.7;
  const h = 56.7 * scale;
  const x = (size - w) / 2;
  const y = (size - h) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : ''}
    <g transform="translate(${x} ${y}) scale(${scale})">${inner}</g></svg>`;
}

function png(file, svg, size) {
  const out = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  fs.writeFileSync(path.join(root, 'assets', file), out);
  console.log('✓', file);
}

const mono = forLight.replace(/fill="#[0-9a-fA-F]{3,8}"/g, 'fill="#000000"');

png('icon.png', square(1024, forLight, { fraction: 0.78, background: '#FFFFFF' }), 1024);
png('splash-icon.png', square(1024, forLight, { fraction: 0.78 }), 1024);
png('android-icon-foreground.png', square(512, forLight, { fraction: 0.6 }), 512);
png('android-icon-background.png', `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#FFFFFF"/></svg>`, 512);
png('android-icon-monochrome.png', square(432, mono, { fraction: 0.6 }), 432);
png('favicon.png', square(48, forLight, { fraction: 0.9, background: '#FFFFFF' }), 48);
png('logo-light.png', forLight, 800);
png('logo-dark.png', forDark, 800);
console.log('✅ logos.ts + icônes générés');
