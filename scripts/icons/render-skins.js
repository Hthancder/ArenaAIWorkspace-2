// Regenerate with node scripts/icons/render-skins.js (artist tool only, sharp 0.35.6).
// App builds use the checked-in PNGs. iOS requires RGB, no alpha, including alternate icons.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'assets', 'icon-source.svg'), 'utf8');

// every colour of the original, by role
const BASE = {
  bg: ['#3A1424', '#170A10', '#0A0708'],
  bloom: ['#B8345A', '#6A1C34', '#220A12'],
  gold: ['#FFF7E4', '#F3DFB2', '#D9B67F', '#9C7645'],
  halo: ['#C79E62', '#FFF6DE', '#EFD9A6', '#A9824C'],
  shadow: '#05030A',
  hi: ['#FFF9E6', '#FFFBEE'],
};


/** id → material overrides (anything left out keeps the original) */
const SKINS = {
  // the original HolySic icon colours (royal purple + bright gold)
  amethyst: {
    bg: ['#341A66', '#170B30', '#07050D'],
    bloom: ['#9A6BE0', '#5B2FA0', '#2A1452'],
    gold: ['#FFF6D6', '#FCE29A', '#F2B843', '#B9761A'],
    halo: ['#E9A93A', '#FFF4CF', '#FDE68A', '#D48F22'],
    hi: ['#FFF8E1', '#FFFBEA'],
  },
  midnight: {
    bg: ['#1C2645', '#0C1126', '#04050A'],
    bloom: ['#7088CC', '#33437A', '#151C38'],
    gold: ['#FFFFFF', '#E9EDF5', '#B9C2D3', '#6D7790'],
    halo: ['#8D97AB', '#FFFFFF', '#E4E9F2', '#7A8398'],
    hi: ['#FFFFFF', '#FFFFFF'],
  },
  rose: {
    bg: ['#5C1A3A', '#2B0B1D', '#0B0408'],
    bloom: ['#E27FAA', '#A23668', '#4A1230'],
    gold: ['#FFF1EB', '#F9D0C2', '#E59C87', '#A4584A'],
    halo: ['#D58670', '#FFEFE8', '#F7C7B7', '#B56A56'],
    hi: ['#FFF4F0', '#FFF6F2'],
  },
  emerald: {
    bg: ['#0F4C3B', '#07271F', '#030B08'],
    bloom: ['#52D3A8', '#1F7A5E', '#0B3328'],
    gold: ['#FFF6D6', '#FCE29A', '#F2B843', '#B9761A'],
    halo: ['#E9A93A', '#FFF4CF', '#FDE68A', '#D48F22'],
  },
  ocean: {
    bg: ['#0F3D69', '#071D37', '#03080F'],
    bloom: ['#5EB9F2', '#1F6AA8', '#0A2A4A'],
    gold: ['#F4FFFF', '#D2F6F8', '#90DCE7', '#3B8BA6'],
    halo: ['#68C3D8', '#F2FFFF', '#C4F1F6', '#3C97B3'],
    hi: ['#F4FFFF', '#F8FFFF'],
  },
  ember: {
    bg: ['#6C2C11', '#351306', '#0D0502'],
    bloom: ['#FF9C5C', '#C4541F', '#5A200A'],
    gold: ['#FFF9E8', '#FFE4AA', '#F8BA56', '#BE781F'],
    halo: ['#E9A93A', '#FFF4CF', '#FDE68A', '#D48F22'],
  },
  ivory: {
    bg: ['#FFFBF1', '#F1E8D3', '#DACCAF'],
    bloom: ['#FFFFFF', '#FFF6DF', '#F3E6C6'],
    gold: ['#7B4FC6', '#55299A', '#33156E', '#1A0A3E'],
    shadow: '#5A4320',
    halo: ['#562798', '#8755CD', '#55299A', '#1A0A3E'],
  },
  oled: {
    bg: ['#0B0B0C', '#050505', '#000000'],
    bloom: ['#8C6A2C', '#3B2A10', '#000000'],
    shadow: '#000000',
  },
};

function skinSvg(over) {
  const colors = new Map();
  for (const [role, replacement] of Object.entries(over)) {
    [BASE[role]].flat().forEach((color, i) => colors.set(color, [replacement].flat()[i]));
  }
  return SRC.replace(/#[0-9A-F]{6}/g, key => colors.get(key) || key);
}

async function write(name, svg, size, opaque = false) {
  const render = sharp(Buffer.from(svg)).resize(size);
  if (opaque) render.removeAlpha();
  await render.png({ compressionLevel: 9 }).toFile(path.join(ROOT, 'assets', name + '.png'));
}

async function render() {
  fs.mkdirSync(path.join(ROOT, 'assets/app-icons/preview'), { recursive: true });
  for (const [id, over] of Object.entries({ default: {}, ...SKINS })) {
    const svg = skinSvg(over);
    await write(id === 'default' ? 'icon' : 'app-icons/' + id, svg, 1024, true);
    await write('app-icons/preview/' + id, svg, 180, true);
  }
  await write('favicon', SRC, 48, true);
  const omit = (svg, id) => {
    const layer = new RegExp('<g id="' + id + '"[^>]*>[\\s\\S]*?</g>');
    if (!layer.test(svg)) throw Error('Missing icon layer ' + id);
    return svg.replace(layer, '');
  };
  const mark = omit(SRC, 'back');
  const frame = (box) => mark.replace('0 0 1024 1024', box);
  await write('widget-mark', frame('144 144 736 736'), 192);
  await write('adaptive-icon', frame('-256 -256 1536 1536'), 1024);
  // iOS legacy splash uses aspect-fit across the whole window. 31.25% of the short edge
  // corresponds to the 1024 artboard below. The two motion planes share a common pivot.
  await write('splash-icon', frame('-1126.4 -1126.4 3276.8 3276.8'), 1024);
  await write('launch-letter', omit(mark, 'crown'), 640);
  await write('launch-halo', omit(mark, 'letter'), 640);
}

render().catch(error => { console.error(error); process.exitCode = 1; });
