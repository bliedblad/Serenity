export const SZ = 800;
export const SK = '#2a2a3a';
export const SW = 1.5;

function named(list) {
  return list.map(function (pair) { return { name: pair[0], hex: pair[1] }; });
}

/** Default palette matches watercolor-playground exactly: 15 named pigments. */
export const THEMES = {
  Watercolor: named([
    ['Hansa Yellow', '#f6d409'],
    ['New Gamboge', '#f0a202'],
    ['Pyrrol Scarlet', '#e0301e'],
    ['Quinacridone Rose', '#d0306a'],
    ['Dioxazine Violet', '#4b2c7a'],
    ['French Ultramarine', '#2338a8'],
    ['Phthalo Blue', '#0e5a9c'],
    ['Phthalo Green', '#0b6e5a'],
    ['Sap Green', '#4f7d2a'],
    ['Yellow Ochre', '#c8902e'],
    ['Burnt Sienna', '#a0522d'],
    ['Burnt Umber', '#5c3a21'],
    ["Payne's Grey", '#3b4552'],
    ['Lamp Black', '#1b1b1f'],
    ['White Gouache', '#f7f5ef']
  ]),
  Spring: named([
    ['Cherry Blossom', '#f4a7bb'],
    ['Petal Pink', '#fbc4d4'],
    ['Peach Bloom', '#f7c6a3'],
    ['Buttercup', '#fff1c1'],
    ['Meadow Gold', '#e8f5b0'],
    ['Fresh Leaf', '#8ecf6d'],
    ['Moss Green', '#5bb450'],
    ['Fern', '#6ec5a8'],
    ['Mint', '#b5ead7'],
    ['Sky Blue', '#7ec8e3'],
    ['Periwinkle', '#b6ccfe'],
    ['Lilac', '#c3b1e1'],
    ['Lavender', '#d5a6e6'],
    ['Willow', '#c9e4de'],
    ['Cloud White', '#fff8f2']
  ]),
  Autumn: named([
    ['Harvest Gold', '#e5b75f'],
    ['Amber', '#d4a24e'],
    ['Pumpkin', '#e8915a'],
    ['Maple Red', '#c45d1a'],
    ['Cranberry', '#a63c06'],
    ['Russet', '#8b2500'],
    ['Copper', '#c97b3a'],
    ['Burnt Orange', '#d4753e'],
    ['Chestnut', '#a0522d'],
    ['Olive', '#6b7339'],
    ['Forest Floor', '#556b2f'],
    ['Bark', '#7a4e2d'],
    ['Walnut', '#5c3317'],
    ['Ink Brown', '#3e2723'],
    ['Parchment', '#c9b37f']
  ]),
  Winter: named([
    ['Snow', '#e8f0fe'],
    ['Ice Blue', '#d4e4f7'],
    ['Frost', '#b0cde8'],
    ['Glacier', '#89b4d6'],
    ['Winter Sky', '#6699cc'],
    ['Pine', '#3a6591'],
    ['Holly', '#3d8b8a'],
    ['Evergreen', '#467f8b'],
    ['Slate', '#708090'],
    ['Pewter', '#8f9baa'],
    ['Midnight', '#1b3a5c'],
    ['Berry', '#5c8a9e'],
    ['Plum Frost', '#d5c6e0'],
    ['Silver', '#cfd8dc'],
    ['Moonlight', '#e0e5ec']
  ])
};

export const THEME_SHORT = {
  Watercolor: 'Watercolor',
  Spring: 'Spring',
  Autumn: 'Autumn',
  Winter: 'Winter'
};

export let PALETTE = THEMES.Watercolor.map(function (e) { return e.hex; });
export let PALETTE_NAMES = THEMES.Watercolor.map(function (e) { return e.name; });

export function setPalette(entries) {
  PALETTE.length = 0;
  PALETTE_NAMES.length = 0;
  entries.forEach(function (entry) {
    if (typeof entry === 'string') {
      PALETTE.push(entry);
      PALETTE_NAMES.push(entry);
    } else {
      PALETTE.push(entry.hex);
      PALETTE_NAMES.push(entry.name);
    }
  });
}

export function colorNameForHex(hex) {
  var n = String(hex || '').toLowerCase();
  for (var i = 0; i < PALETTE.length; i++) {
    if (String(PALETTE[i]).toLowerCase() === n) return PALETTE_NAMES[i];
  }
  return 'Custom';
}

export const PAT_NAMES = [
  'Mandala','Floral','Geometric','Zentangle','Ocean','Elephant',
  'Butterfly','Celestial','Garden','Mosaic','Kente','Sashiko','Paisley'
];

export const SND_NAMES = ['Chimes','Wind','Birds','Ocean','Rain','Crystal','Harp','Zen Bowl'];

export const S = {
  tool: 'fill',
  color: null,
  theme: 'Watercolor',
  gc1: null, gc2: null,
  gradType: 'linear',
  gradAngle: 90,
  brushSz: 5, brushOp: 1,
  pencilSz: 12,
  waterSz: 18,
  fillStyle: 'solid',
  stayInLines: true,
  stylusOnly: false,
  pencilOnly: false,
  penSeen: false,
  musicOn: false,
  pat: 0, snd: 0, vol: 0.5,
  panning: false, panPt: null,
  gradItem: null, gradPt: null,
  brushPath: null,
  penClip: null,
  pencilStroke: null,
  drawLast: null,
  gcSel: 1,
};
