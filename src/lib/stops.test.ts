import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { combine, joinStations, parseLines, parseServed, type Stop } from './stops'

const ign = {
  features: [{
    geometry: { coordinates: [7.4537, 43.8766] },
    properties: { cleabs: 'GARE', nature: 'Gare voyageurs uniquement', toponyme: 'Gare de Sospel', etat_de_l_objet: 'En service' },
  }],
}
const horaires = [
  { name: 'Sospel', stopId: 'ter', lat: 43.87659, lon: 7.45379, modes: ['REGIONAL_RAIL'] },
  { name: 'Cimetière', stopId: 'aller', lat: 43.87664, lon: 7.44426, modes: ['BUS'] },
  { name: 'Cimetière', stopId: 'retour', lat: 43.87669, lon: 7.44413, modes: ['BUS'] },
]
const osm = {
  elements: [
    { type: 'node', id: 1, lat: 43.8765, lon: 7.4538, tags: { railway: 'station', name: 'Sospel' } },
    { type: 'node', id: 2, lat: 43.88, lon: 7.448, tags: { highway: 'bus_stop', name: 'Navette du col' } },
  ],
}
const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)))
const down = () => Promise.resolve(new Response('', { status: 504 }))
const never = () => new Promise<Response>(() => {})

let loadStops: typeof import('./stops').loadStops
let parts: string[][]
const load = async () => (await loadStops([7.44, 43.87, 7.46, 43.89], (p) => parts.push(p.map((s) => s.name)))).map((s) => s.name)
/** Une réponse par serveur ; pour OpenStreetMap, une par appel. */
const serve = (timetables: () => Promise<Response>, ...overpass: (() => Promise<Response>)[]) =>
  vi.stubGlobal('fetch', (url: string) => (url.includes('geopf') ? reply(ign) : url.includes('transitous') ? timetables() : overpass.shift()!()))

beforeEach(async () => {
  vi.resetModules()
  loadStops = (await import('./stops')).loadStops
  parts = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('gares et arrêts', () => {
  it("montre la gare et les cars sans attendre OpenStreetMap, qui complète ensuite", async () => {
    let answer = (_: Promise<Response>) => {}
    serve(() => reply(horaires), () => new Promise((r) => (answer = r)))
    const all = load()
    await vi.advanceTimersByTimeAsync(100)
    expect(parts.at(-1)).toEqual(['Gare de Sospel', 'Cimetière'])
    answer(reply(osm))
    expect(await all).toEqual(['Gare de Sospel', 'Cimetière', 'Navette du col'])
  })

  it("se passe d'OpenStreetMap en panne, et demande au miroir quand il traîne", async () => {
    serve(() => reply(horaires), down, down, down)
    const all = load()
    await vi.advanceTimersByTimeAsync(4000)
    expect(await all).toEqual(['Gare de Sospel', 'Cimetière'])

    vi.resetModules()
    loadStops = (await import('./stops')).loadStops
    serve(down, never, () => reply(osm))
    const mirrored = load()
    await vi.advanceTimersByTimeAsync(6100)
    expect(await mirrored).toEqual(['Gare de Sospel', 'Navette du col'])
  })

  it('garde la gare et signale le manque quand les deux autres sources sont en panne', async () => {
    serve(down, down, down, down)
    const all = expect(load()).rejects.toThrow('incomplets')
    await vi.advanceTimersByTimeAsync(4000)
    await all
    expect(parts.at(-1)).toEqual(['Gare de Sospel'])
    // Tout de suite après, on ne redemande rien.
    vi.stubGlobal('fetch', () => expect.unreachable())
    await expect(load()).rejects.toThrow('incomplets')
  })

  it('en vue large, demande les gares de train seules, une fois par grande tuile', async () => {
    const { loadStations } = await import('./stops')
    const urls: string[] = []
    let answer = () => {}
    const ready = new Promise<void>((r) => (answer = r))
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      await ready
      return reply(url.includes('geopf') ? ign : [{ name: 'BREIL', stopId: 'breil', lat: 43.94, lon: 7.51, modes: ['REGIONAL_RAIL'], importance: 0.3 }])
    })
    const names = (list: Stop[]) => list.map((s) => s.name)
    // La carte bouge pendant le chargement : la seconde demande attend la première.
    const both = Promise.all([loadStations([7, 43.5, 8, 44], () => {}), loadStations([7.1, 43.5, 8, 44], () => {})])
    await vi.advanceTimersByTimeAsync(10)
    answer()
    expect((await both).map(names)).toEqual([['Gare de Sospel', 'Breil'], ['Gare de Sospel', 'Breil']])
    expect(urls).toHaveLength(2)
    await loadStations([7, 43.5, 8, 44], () => expect.unreachable())
    expect(urls).toHaveLength(2)
  })

  it("en vue large, garde le nom de l'IGN et l'importance donnée par les horaires", () => {
    const gare = (id: string, name: string, lng: number, lat: number, rank?: number): Stop => ({ id, name, lng, lat, rank, kind: 'train', type: 'Gare', network: '', major: true })
    const joined = joinStations(
      [gare('ign', 'Gare de Bourg-Saint-Maurice', 6.771, 45.619), gare('sans nom', 'Gare', 5.697, 44.671)],
      [gare('sncf', 'Bourg-St-Maurice', 6.772, 45.618, 0.4), gare('autre', 'Bourg-St-Maurice', 6.772, 45.63, 0.1), gare('lus', 'Lus-la-Croix-Haute', 5.697, 44.671, 0.2), gare('it', 'Susa', 7.052, 45.139, 0.1)],
    )
    expect(joined.map((s) => [s.name, s.rank])).toEqual([['Gare de Bourg-Saint-Maurice', 0.4], ['Lus-la-Croix-Haute', 0.2], ['Susa', 0.1]])
  })

  it('reconnaît les moyens de transport, sans les points de covoiturage', () => {
    const kinds = (modes: string[]) => parseServed([{ name: 'A', stopId: 'a', lat: 45, lon: 6, modes }]).map((s) => [s.kind, s.major])
    expect(kinds(['BUS', 'REGIONAL_RAIL'])).toEqual([['train', true]])
    expect(kinds(['ODM'])).toEqual([['car', false]])
    expect(kinds(['RIDE_SHARING'])).toEqual([])
    expect(parseServed([{ name: 'COL DES MONTETS', stopId: 'a', lat: 45, lon: 6, modes: ['BUS'] }])[0].name).toBe('Col des Montets')
  })

  it('réunit les passages par ligne, du plus au moins fréquent', () => {
    const bus = (headsign: string, displayName = '15') => ({ mode: 'BUS', displayName, headsign, agencyName: 'Zest' })
    const train = (displayName: string, headsign: string) => ({ mode: 'REGIONAL_RAIL', displayName, headsign, agencyName: 'ZOU ! TER' })
    expect(parseLines([
      bus('Castillon Village'), bus('GARE ROUTIERE'), bus('GARE ROUTIERE'), bus('Moulinet', 'S1'),
      train('TER 881304', 'Nice-Ville'), train('TER 881308', 'Nice-Ville'), train('TER 22991', 'Tende'),
      { mode: 'COACH', displayName: 'FlixBus N740', headsign: 'Lyon' }, { mode: 'COACH', displayName: 'FlixBus 709', headsign: 'Turin' },
      { mode: 'BUS', displayName: 'TER 33326', tripTo: { name: 'Chambéry - Challes-les-Eaux' } }, { mode: 'BUS', displayName: 'TER 33331', tripTo: { name: 'Moûtiers-Salins-Brides-les-B.' } },
      { mode: 'BUS', displayName: 'Y51', headsign: 'Annecy - Gare Routière' }, { mode: 'BUS', displayName: 'C1', headsign: 'Grenoble, Cité Jean Macé' },
      train('EST 9987', 'Amsterdam Centraal'), train('TGV INOUI 5116', 'Paris Gare de Lyon'), train('TGV INOUI 5118', 'Paris-Gare-de-Lyon'), train('TGV INOUI 5120', 'Lyon Part Dieu'),
      { mode: 'RIDE_SHARING', headsign: 'Nice' }, { mode: 'BUS', displayName: 'LIGNE 1', headsign: 'Le Prorel' }, { mode: 'BUS', displayName: 'Navette du Tour', tripTo: { name: 'LE TOUR' } },
    ])).toEqual([
      { group: 'Trains', name: 'Eurostar', ends: ['Amsterdam'] },
      { group: 'Trains', name: 'TER', ends: ['Nice', 'Tende'] },
      { group: 'Trains', name: 'TGV', ends: ['Paris', 'Lyon'] },
      { group: 'Bus et cars', name: 'FlixBus', ends: ['Lyon', 'Turin'] },
      { group: 'Bus et cars', name: 'Navette du Tour', ends: ['Le Tour'] },
      { group: 'Bus et cars', name: 'TER', ends: ['Chambéry - Challes-les-Eaux', 'Moûtiers-Salins-Brides-les-Bains'] },
      { group: 'Bus et cars', name: 'Ligne 1', ends: ['Le Prorel'] },
      { group: 'Bus et cars', name: 'Ligne 15', ends: ['Gare routière', 'Castillon Village'] },
      { group: 'Bus et cars', name: 'Ligne C1', ends: ['Grenoble - Cité Jean Macé'] },
      { group: 'Bus et cars', name: 'Ligne S1', ends: ['Moulinet'] },
      { group: 'Bus et cars', name: 'Ligne Y51', ends: ['Annecy'] },
    ])
  })

  it('remet en forme les noms mal écrits par les transporteurs', () => {
    const ends = (headsign: string, mode = 'BUS') => parseLines([{ mode, displayName: 'X1', headsign }])[0].ends[0]
    expect(ends('LA NORMA Rond-Point - Villarodin-Bourget')).toBe('La Norma Rond-Point - Villarodin-Bourget')
    expect(ends('MONTGENEVRE- GARE ROUTIERE')).toBe('Montgenevre')
    expect(ends('BRIANCON- GARE SNCF')).toBe('Briancon - Gare SNCF')
    expect(ends('BRIANCON- LE PROREL')).toBe('Briancon - Le Prorel')
    expect(ends('GARE SNCF DE BRIANCON')).toBe('Gare SNCF de Briancon')
    expect(ends('Gare Routière')).toBe('Gare Routière')
    expect(ends('Italie - OULX Gare TGV')).toBe('Italie - Oulx Gare TGV')
    expect(ends('MILANO CENTRALE', 'HIGHSPEED_RAIL')).toBe('Milan')
    expect(ends('Paris Austerlitz', 'LONG_DISTANCE')).toBe('Paris')
    expect(ends('Aix-les-Bains le Revard', 'REGIONAL_RAIL')).toBe('Aix-les-Bains')
    const names = ['TA2A', 'LIGNE 5', 'NAVETTE DU TOUR', 'TAAG'].map((displayName) => parseLines([{ mode: 'BUS', displayName }])[0].name)
    expect(names).toEqual(['Ligne TA2A', 'Ligne 5', 'Navette du Tour', 'Ligne TAAG'])
  })

  it("garde deux arrêts voisins d'une même source, mais pas leur double venu d'une autre", () => {
    const stop = (id: string, lat: number): Stop => ({ id, lng: 6, lat, name: id, kind: 'car', type: '', network: '', major: false })
    expect(combine([[stop('a', 45), stop('b', 45.0003)], [stop('c', 45.0002), stop('d', 45.01)]]).map((s) => s.id)).toEqual(['a', 'b', 'd'])
  })
})
