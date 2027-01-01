import { BALISES } from './balises'
import { PLAN_TILES, TOP25_TILES } from './fonds'
import { wmts } from '../lib/tiles'
import type { ExpressionSpecification, FilterSpecification, Map as GlMap, SkySpecification, StyleSpecification } from 'maplibre-gl'

const INK = '#1b2230'
const EMPTY = { type: 'FeatureCollection' as const, features: [] }

const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`
const IGN = link('https://www.ign.fr', 'IGN')
/** Hors de France, OpenTopoMap prend la suite des deux cartes. */
const MAP_CREDIT = `${IGN}, hors de France © ${link('https://opentopomap.org', 'OpenTopoMap')} (CC-BY-SA), SRTM`
const raster = (tiles: string, minzoom: number, maxzoom: number, attribution: string) => ({
  type: 'raster' as const, tiles: [tiles], tileSize: 256, minzoom, maxzoom, attribution,
})

/** Rouge : non. Orange : sous conditions. Gris : à vérifier. Les mêmes teintes que `.biv-mark`. */
const BIVOUAC: ExpressionSpecification = ['match', ['get', 'status'], 'conditions', '#d97000', 'verifier', '#4b5563', '#c4161c']

/** Violet, comme les sentiers locaux de Waymarked Trails : une seule légende pour les deux sources. */
const LOCAL = '#7e32c6'
/** Dessinées sur place avec la police de l'appli. MapLibre lit la graisse dans le premier nom. */
const FONT = ['Sofia Sans Bold', 'Sofia Sans Variable']

/**
 * Importance d'un lieu habité, de 1 (métropole) à 5 (commune) puis 6 (hameau, quartier).
 * Le Plan IGN change de vocabulaire selon le zoom : « commune 2 », « TYPO_A_4 », « BAT_COMMUNE_3_T »…
 */
/** Gares et haltes ferroviaires, sans les arrêts de tram. */
const TRAIN: ExpressionSpecification = ['all', ['==', ['get', 'icon'], 'train'], ['get', 'major']]
const typo = ['get', 'txt_typo'] as ExpressionSpecification
const RANK: ExpressionSpecification = [
  'match', typo,
  ['commune 1', 'commune 1 capitale', 'TYPO_A_1', 'BAT_COMMUNE_1', 'BAT_COMMUNE_1_T'], 1,
  ['commune 2', 'commune 2 capitale', 'TYPO_A_2', 'BAT_COMMUNE_2', 'BAT_COMMUNE-2', 'BAT_COMMUNE_2_T'], 2,
  ['commune 3', 'commune 3 capitale', 'TYPO_A_3', 'BAT_COMMUNE_3', 'BAT_COMMUNE_3_T'], 3,
  ['TYPO_A_4', 'BAT_COMMUNE_4', 'BAT_COMMUNE_4_T'], 4,
  ['TYPO_A_5', 'BAT_COMMUNE_5', 'BAT_COMMUNE_5_T', 'BAT_CHEF_LIEU_COM', 'BAT_CHEF_LIEU_COM_T', 'BAT_CHEF_LIEU_COM-T', 'BAT_ANCIENNE_COM', 'BAT_ANCIENNE_COM_T', 'BAT_COMMUNE_ASSOCIEE', 'BAT_COMMUNE_ASSOCIEE_T', 'Commune très petite'], 5,
  ['case', ['in', ['get', 'symbo'], ['literal', ['COMMUNE_CHEF_LIEU', 'COMMUNE_FUSIONNEE']]], 5, 6],
]

/** Tronçons où passe un itinéraire, par son nom. */
export const along = (names: string[]): FilterSpecification => ['any', ...names.map((n): ExpressionSpecification => ['in', `\n${n}\n`, ['get', 'noms']])]

/** En dessous de ce zoom, la TOP 25 n'est plus qu'une texture : le Plan IGN prend le relais. */
const TOP25_FROM = 10.2

const FLUO: ExpressionSpecification = ['case', ['get', 'active'], 0.78, 0.4]
const INKED: ExpressionSpecification = ['case', ['get', 'provisoire'], 0.45, 1]

/** Fait ressortir une rando parmi toutes celles du menu, ou aucune. */
export function spotlight(map: GlMap, id: string | null) {
  const it: ExpressionSpecification = ['==', ['get', 'trip'], id ?? '']
  map.setPaintProperty('fluo', 'line-opacity', id ? ['case', it, 0.95, 0.3] : FLUO)
  map.setPaintProperty('trace', 'line-opacity', id ? ['case', it, 1, 0.4] : INKED)
  map.setPaintProperty('trace-direct', 'line-opacity', id ? ['case', it, 1, 0.4] : 1)
}

const style: StyleSpecification = {
  version: 8,
  sources: {
    top25: raster(TOP25_TILES, 6, 16, MAP_CREDIT),
    plan: raster(PLAN_TILES, 0, 18, MAP_CREDIT),
    photo: raster(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg'), 0, 19, IGN),
    pentes: raster(wmts('GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN', 'png'), 0, 17, IGN),
    balises: raster(BALISES, 0, 17, link('https://hiking.waymarkedtrails.org', 'Waymarked Trails')),
    sentiers: { type: 'geojson', data: EMPTY, attribution: `Sentiers : ${IGN}, départements et parcs` },
    lieux: { type: 'vector', tiles: ['https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf'], minzoom: 5, maxzoom: 15, attribution: IGN },
    // Au-delà du niveau 12, Mapterhorn ne couvre plus tous les pays : on agrandit celui-ci.
    relief: {
      type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: 12,
      attribution: `Relief : ${link('https://mapterhorn.com/attribution', 'Mapterhorn')}`,
    },
    rue: {
      type: 'vector', tiles: ['https://api.panoramax.xyz/api/map/{z}/{x}/{y}.mvt'], minzoom: 0, maxzoom: 15,
      attribution: link('https://panoramax.fr', 'Panoramax'),
    },
    bivouac: { type: 'geojson', data: EMPTY, attribution: `Zones protégées : ${IGN}, INPN` },
    jours: { type: 'geojson', data: EMPTY },
    trace: { type: 'geojson', data: EMPTY, attribution: `© ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}` },
    refuges: { type: 'geojson', data: EMPTY, attribution: `${link('https://www.refuges.info', 'refuges.info')} CC BY-SA` },
    gares: { type: 'geojson', data: EMPTY },
    curseur: { type: 'geojson', data: EMPTY },
  },
  layers: [
    { id: 'fond', type: 'background', paint: { 'background-color': '#eef0ec' } },
    { id: 'top25-loin', type: 'raster', source: 'plan', maxzoom: TOP25_FROM },
    { id: 'top25', type: 'raster', source: 'top25', minzoom: TOP25_FROM },
    { id: 'plan', type: 'raster', source: 'plan', layout: { visibility: 'none' } },
    { id: 'photo', type: 'raster', source: 'photo', layout: { visibility: 'none' } },
    { id: 'pentes', type: 'raster', source: 'pentes', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.38 } },
    {
      id: 'bivouac-teinte', type: 'fill', source: 'bivouac', filter: ['in', ['get', 'status'], ['literal', ['conditions', 'verifier']]], layout: { visibility: 'none' },
      paint: { 'fill-color': BIVOUAC, 'fill-opacity': ['match', ['get', 'status'], 'conditions', 0.2, 0.1] },
    },
    { id: 'bivouac-non', type: 'fill', source: 'bivouac', filter: ['in', ['get', 'status'], ['literal', ['interdit', 'lieux']]], layout: { visibility: 'none' }, paint: { 'fill-pattern': 'hachures', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.85, 13, 0.4] } },
    {
      id: 'bivouac-bord', type: 'line', source: 'bivouac', filter: ['!=', ['get', 'status'], 'verifier'], layout: { visibility: 'none', 'line-join': 'round' },
      paint: { 'line-color': BIVOUAC, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 14, 2.6] },
    },
    {
      id: 'bivouac-doute', type: 'line', source: 'bivouac', filter: ['==', ['get', 'status'], 'verifier'], layout: { visibility: 'none' },
      paint: { 'line-color': BIVOUAC, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 14, 2.2], 'line-dasharray': [3, 2] },
    },
    {
      id: 'sentiers-vif', type: 'line', source: 'sentiers', filter: along([]), layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': LOCAL, 'line-opacity': 0.38, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 9, 15, 17] },
    },
    {
      id: 'sentiers-bord', type: 'line', source: 'sentiers', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#fff', 'line-opacity': 0.75, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.4, 13, 4.6, 16, 7] },
    },
    {
      id: 'sentiers', type: 'line', source: 'sentiers', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': LOCAL, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 13, 2.4, 16, 4] },
    },
    { id: 'balises', type: 'raster', source: 'balises', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.85 } },
    {
      id: 'rue', type: 'line', source: 'rue', 'source-layer': 'sequences', layout: { visibility: 'none', 'line-cap': 'round' },
      paint: { 'line-color': '#0a8f8a', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 14, 4], 'line-opacity': 0.75 },
    },
    {
      id: 'fluo', type: 'line', source: 'jours',
      layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['case', ['get', 'active'], 1, 0] },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 7, 12, 12, 15, 20],
        'line-opacity': FLUO,
      },
    },
    {
      id: 'trace', type: 'line', source: 'trace', filter: ['==', ['get', 'mode'], 'sentier'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': INK,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.4, 12, 2.2, 16, 3.2],
        'line-opacity': INKED,
      },
    },
    {
      id: 'trace-direct', type: 'line', source: 'trace', filter: ['!=', ['get', 'mode'], 'sentier'],
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'mode'], 'transport', '#0b5cab', INK],
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.6, 16, 3.2], 'line-dasharray': [2, 1.6],
      },
    },
    { id: 'trace-prise', type: 'line', source: 'trace', paint: { 'line-color': '#000', 'line-opacity': 0.001, 'line-width': 22 } },
    {
      id: 'sens', type: 'symbol', source: 'jours', minzoom: 11.5,
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-image': 'sens', 'icon-size': 0.9, 'icon-allow-overlap': true },
    },
    {
      id: 'sentiers-nom', type: 'symbol', source: 'sentiers', minzoom: 12.3, filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        visibility: 'none', 'text-field': ['get', 'nom'], 'text-font': FONT, 'text-size': 13, 'text-max-width': 11, 'text-line-height': 1.15, 'text-padding': 8,
      },
      paint: { 'text-color': '#4f1a86', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
    },
    {
      id: 'lieux', type: 'symbol', source: 'lieux', 'source-layer': 'toponyme_localite_ponc',
      // Pays et continents écartés ; les hameaux attendent que l'on soit assez près.
      filter: ['all', ['!', ['in', 'pays', typo]], ['!=', typo, 'continent'], ['step', ['zoom'], ['<=', RANK, 4], 9.5, ['<=', RANK, 5], 13, true]],
      layout: {
        visibility: 'none', 'text-field': ['get', 'texte'], 'text-font': FONT, 'text-max-width': 8, 'text-line-height': 1.1, 'text-padding': 5,
        'text-size': ['interpolate', ['linear'], ['zoom'], 7, ['match', RANK, 1, 18, 2, 16, 3, 14, 13], 14, ['match', RANK, 1, 25, 2, 23, 3, 21, 4, 19, 5, 17, 14]],
        'symbol-sort-key': RANK,
      },
      paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(27, 34, 48, 0.85)', 'text-halo-width': 1.5 },
    },
    {
      id: 'gares', type: 'symbol', source: 'gares', filter: ['!', TRAIN],
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.62, 13, ['case', ['get', 'major'], 0.95, 0.72], 16, 1],
        'icon-allow-overlap': ['step', ['zoom'], false, 12, true], 'symbol-sort-key': ['case', ['get', 'major'], 1, 0],
      },
    },
    {
      id: 'refuges', type: 'symbol', source: 'refuges',
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 13, ['case', ['get', 'abri'], 0.95, 0.72], 16, 1],
        'icon-allow-overlap': ['step', ['zoom'], false, 12.5, true], 'symbol-sort-key': ['get', 'rang'],
      },
    },
    {
      // Au-dessus des refuges, qui sinon les chasseraient de la carte dézoomée.
      id: 'trains', type: 'symbol', source: 'gares', filter: TRAIN,
      layout: {
        visibility: 'none', 'icon-image': 'train',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.46, 9, 0.62, 13, 0.95, 16, 1],
        // De loin elles s'espacent, et la plus importante du coin passe devant.
        'icon-padding': ['interpolate', ['linear'], ['zoom'], 6, 16, 7.5, 9, 9, 2],
        'icon-allow-overlap': ['step', ['zoom'], false, 12, true], 'symbol-sort-key': ['-', 1, ['get', 'rang']],
      },
    },
    { id: 'curseur', type: 'circle', source: 'curseur', paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': INK, 'circle-stroke-width': 3 } },
  ],
}

const sky = (up: string, far: string): SkySpecification => ({
  'sky-color': up, 'horizon-color': far, 'fog-color': far, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85,
})

/**
 * De nuit, le fond garde ses couleurs et baisse de lumière, comme une carte papier à la frontale.
 * L'inverser le rendrait noir, mais les ombres aussi : les vallées sembleraient des crêtes.
 */
const LIGHT = { background: '#eef0ec', sky: sky('#a9cbe6', '#e4ebee'), map: 1, photo: 1, soft: 0 }
const DARK: typeof LIGHT = { background: '#2a303b', sky: sky('#1a2333', '#39424f'), map: 0.68, photo: 0.78, soft: -0.12 }

/** Réglages de chaque calque de fond, de jour ou de nuit. */
const shades = (dark: boolean): [string, string, string | number][] => {
  const c = dark ? DARK : LIGHT
  return [
    ['fond', 'background-color', c.background],
    ...['top25-loin', 'top25', 'plan'].flatMap((id): [string, string, number][] => [[id, 'raster-brightness-max', c.map], [id, 'raster-saturation', c.soft]]),
    ['photo', 'raster-brightness-max', c.photo],
  ]
}

export function styleFor(dark: boolean): StyleSpecification {
  const all = shades(dark)
  const layers = style.layers.map((l) => ({ ...l, paint: { ...l.paint, ...Object.fromEntries(all.flatMap(([id, k, v]) => (id === l.id ? [[k, v]] : []))) } }))
  return { ...style, sky: (dark ? DARK : LIGHT).sky, layers: layers as StyleSpecification['layers'] }
}

export function shade(map: GlMap, dark: boolean) {
  for (const [id, k, v] of shades(dark)) map.setPaintProperty(id, k as 'raster-brightness-max', v as number)
  map.setSky((dark ? DARK : LIGHT).sky)
}
