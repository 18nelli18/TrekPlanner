import { describe, expect, it, vi } from 'vitest'
import type { Travel, TravelStep, Trip } from '../types'
import { editStep, emptyTravel, home, isTown, lasting, pad, parkedCar, reversedTravel, span, summary, timeline, travelState } from './travel'
import { travelPlaces } from './names'
import { addDays, parisTime, parseJourneys, searchJourneys, similarDay, stopName } from './transit'

const step = (id: string, mode: TravelStep['mode'], from: string, to: string, departure = '', arrival = '', detail = ''): TravelStep =>
  ({ id, mode, from, to, departure, arrival, detail })
const travel = (patch: Partial<Travel>): Travel => ({ ...emptyTravel(), ...patch })
const trip = (t: Trip['travel'], end: [number, number] = [6.93, 46.03]): Trip => ({
  id: 't', name: '', startDate: null, pace: { flat: 4, up: 300, down: 500, rest: 10 }, preference: 'balise', updatedAt: 0, travel: t,
  waypoints: [{ id: 'a', lng: 6.8, lat: 45.89, mode: 'sentier' }, { id: 'b', lng: end[0], lat: end[1], mode: 'sentier' }],
})

describe('voyage', () => {
  it('compte les heures au-delà de minuit', () => {
    expect(span([step('1', 'train', 'A', 'B', '22:30', '05:15'), step('2', 'car', 'B', 'C', '06:00', '07:00')])).toEqual({ start: 22.5, end: 31 })
    expect(span([step('1', 'train', 'A', 'B', '', '10:00'), step('2', 'car', 'B', 'C', '10:30')])).toEqual({ start: null, end: null })
    expect(span([])).toEqual({ start: null, end: null })
    expect([pad(8.5), pad(-1), pad(24.25), pad(23.999)]).toEqual(['08:30', '23:00', '00:15', '00:00'])
  })
  it('rentre au point de départ, sauf autre lieu noté', () => {
    const out = travel({ place: 'Lyon', at: [4.8, 45.7] })
    expect(home(trip({ out }), 'back')).toEqual({ place: 'Lyon', at: [4.8, 45.7] })
    expect(home(trip({ out, back: travel({ notes: 'x' }) }), 'back').place).toBe('Lyon')
    expect(home(trip({ out, back: travel({ place: '' }) }), 'back')).toEqual({ place: '', at: undefined })
    expect(home(trip(undefined), 'out').place).toBe('')
  })
  it("décale l'arrivée en voiture, et garde le lieu de changement d'accord", () => {
    const car = { ...step('1', 'voiture', 'Lyon', 'Annecy', '06:00', '07:30'), minutes: 90 }
    const list = [car, step('2', 'train', 'Annecy', 'Vallorcine', '08:00', '10:00')]
    expect(editStep(list, '1', { departure: '23:15' })[0].arrival).toBe('00:45')
    expect(editStep(list, '1', { arrival: '01:00' })[0].departure).toBe('23:30')
    expect(editStep(list, '1', { to: 'Gare' }).map((s) => s.from)).toEqual(['Lyon', 'Gare'])
    expect(editStep(list, '2', { from: 'Quai' })[0].to).toBe('Quai')
    expect(editStep(editStep(list, '1', { mode: 'train' }), '1', { departure: '09:00' })[0].arrival).toBe('07:30')
  })
  it('résume les moyens de transport', () => {
    const list = [step('1', 'train', 'A', 'B', '07:00', '08:00', 'TER 9'), step('2', 'car', 'B', 'C', '08:10', '09:00', 'S66'), step('3', 'pied', 'C', 'D', '09:00', '09:25')]
    expect(summary(list)).toBe('Train TER 9, bus S66')
    expect(summary([list[2]])).toBe('À pied')
    expect(lasting(list).replace(/\u00a0/g, ' ')).toBe('2 h 25, 1 changement')
    expect(lasting([step('1', 'train', 'A', 'B')])).toBe('direct')
    expect(lasting([step('1', 'voiture', 'A', 'B')])).toBe('')
    expect(summary([step('1', 'voiture', 'A', 'B', '', '', '218 km'), list[0]])).toBe('Voiture, 218 km, train TER 9')
  })
  it('montre chaque lieu une seule fois, et les changements', () => {
    const rows = timeline([
      step('1', 'train', 'Paris', 'Modane', '06:45', '10:49'), step('2', 'car', 'Modane, gare routière', 'Valfrejus', '10:55', '11:25'),
      step('3', 'pied', 'Valfréjus', 'Départ', '11:30', '11:38'),
    ])
    expect(rows.map((r) => (r.kind === 'stop' ? [r.name, r.arrival, r.departure].join('|') : `${r.kind} ${r.minutes}`))).toEqual([
      'Paris||06:45', 'step 244', 'Modane|10:49|', 'change 6', 'Modane, gare routière||10:55', 'step 30', 'Valfrejus|11:25|11:30', 'step 8', 'Départ|11:38|',
    ])
    expect(timeline([])).toEqual([])
  })
  it('compare le trajet aux heures de marche', () => {
    const out = (patch: Partial<Travel>) => travelState({ ...trip({ out: travel(patch) }), startDate: '2027-01-09' }, [], 'out')
    const late = out({ steps: [step('1', 'train', 'A', 'B', '06:45', '11:33')], found: { date: '2027-01-16', hike: [6.8, 45.89] } })
    expect([late.problem, late.other, late.moved, late.date]).toEqual(['tard', '2027-01-16', false, '2027-01-09'])
    const night = [step('1', 'train', 'A', 'B', '21:10', '07:25')]
    expect(out({ steps: night }).problem).toBe('nuit')
    const eve = out({ steps: night, apart: true, found: { date: '2027-01-08', hike: [6.9, 45.89] } })
    expect([eve.problem, eve.date, eve.other, eve.moved]).toEqual([null, '2027-01-08', null, true])
    expect(out({}).margin).toBeNull()
  })
  it('sait où est restée la voiture', () => {
    const out = travel({ steps: [step('1', 'voiture', 'Lyon', 'Les Houches')] })
    expect(parkedCar(trip({ out }))!.away).toBeGreaterThan(15000)
    expect(parkedCar(trip({ out }, [6.801, 45.89]))).toBeNull()
    expect(parkedCar(trip({ out: travel({ steps: [step('1', 'train', 'Lyon', 'Les Houches')] }) }))).toBeNull()
  })
  it("échange aller et retour quand la rando s'inverse, sans garder les horaires", () => {
    const t = {
      out: travel({ place: 'Lyon', booked: true, notes: 'aller', steps: [step('1', 'voiture', 'Lyon', 'Houches', '06:00', '08:00', '218 km')] }),
      back: travel({ steps: [step('2', 'train', 'Vallorcine', 'Annecy', '14:00', '16:00', 'TER 1'), step('3', 'car', 'Annecy', 'Lyon', '16:30', '18:00', '12')] }),
    }
    const r = reversedTravel(t)!
    expect(r.out!.steps.map((s) => [s.from, s.to, s.departure, s.detail])).toEqual([['Lyon', 'Annecy', '', ''], ['Annecy', 'Vallorcine', '', '']])
    expect(r.back!.steps.map((s) => [s.from, s.to, s.detail])).toEqual([['Houches', 'Lyon', '218 km']])
    expect([r.out!.place, r.out!.booked, r.out!.notes]).toEqual(['Lyon', false, 'aller'])
    expect(reversedTravel(undefined)).toBeUndefined()
    expect(reversedTravel({ out: travel({ place: 'Lyon' }) })!.out!.place).toBe('Lyon')
  })
})

describe('horaires', () => {
  it('met gares et communes en tête, avec la ville des rues', () => {
    const at = { lng: 0, lat: 0 }
    const list = [
      { name: 'Rue de Lyon', detail: 'rue, 75012 Paris', ...at }, { name: 'Lyon', detail: 'administratif', ...at }, { name: 'Lyon', detail: 'commune, 69001 Lyon', ...at },
      { name: 'Gare de la Part-Dieu', detail: 'gare voyageurs et fret, 69003 Lyon', ...at }, { name: '45.9, 6.8', detail: 'Coordonnées', ...at },
    ]
    expect(travelPlaces(list).map((p) => p.name)).toEqual(['Gare de la Part-Dieu, Lyon', 'Lyon', 'Rue de Lyon, Paris', '45.9, 6.8'])
  })
  it("passe de l'heure de Paris au temps universel, hiver comme été", () => {
    expect(parisTime('2027-01-09', '06:00')).toBe('2027-01-09T05:00:00Z')
    expect(parisTime('2027-07-10', '06:00')).toBe('2027-07-10T04:00:00Z')
    expect(parisTime('2027-07-10', '00:30')).toBe('2027-07-09T22:30:00Z')
  })
  it('propose le même jour de semaine, une à deux semaines plus tard', () => {
    const today = new Date(2026, 11, 31)
    expect(similarDay('2027-07-10', today)).toBe('2027-01-09')
    expect(similarDay('2027-07-12', today)).toBe('2027-01-11')
    expect(similarDay(null, today)).toBe('2027-01-09')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
  })
  it('garde les trajets utiles et les vraies marches', () => {
    const leg = (mode: string, from: string, to: string, a: string, b: string, displayName?: string) => ({
      mode, from: { name: from }, to: { name: to }, startTime: `2027-01-09T${a}:00Z`, endTime: `2027-01-09T${b}:00Z`, displayName,
      duration: (Date.parse(`2027-01-09T${b}:00Z`) - Date.parse(`2027-01-09T${a}:00Z`)) / 1000,
    })
    const it1 = {
      startTime: '', endTime: '',
      legs: [
        leg('WALK', 'START', 'Lyon Part Dieu', '05:37', '05:38'), leg('REGIONAL_RAIL', 'Lyon Part Dieu', 'Annecy', '05:38', '07:43', 'TER 96500'),
        leg('WALK', 'Annecy', 'Gare routière', '07:43', '07:55'), leg('BUS', 'Gare routière', 'LES HOUCHES - MAIRIE', '08:00', '09:20', '01'),
        leg('WALK', 'LES HOUCHES - MAIRIE', 'END', '09:20', '09:45'),
      ],
    }
    const walk = { startTime: '', endTime: '', legs: [leg('WALK', 'START', 'END', '05:00', '05:40')] }
    const [j, ...others] = parseJourneys({ itineraries: [it1, it1, walk] }, ['Lyon', 'Bellachat'])
    expect(others).toEqual([])
    expect(j.steps.map((s) => [s.mode, s.from, s.departure, s.to, s.arrival, s.detail])).toEqual([
      ['train', 'Lyon Part Dieu', '06:38', 'Annecy', '08:43', 'TER 96500'],
      ['car', 'Annecy, gare routière', '09:00', 'Les Houches - Mairie', '10:20', '01'],
      ['pied', 'Les Houches - Mairie', '10:20', 'Bellachat', '10:45', ''],
    ])
    expect([j.minutes, j.changes, j.day]).toEqual([247, 1, '2027-01-09'])
    // Depuis une ville, à pied jusqu'à la gare routière : un seul nom pour le même quai.
    const bus = { startTime: '', endTime: '', legs: [leg('WALK', 'START', 'Gare routiere', '08:00', '08:10'), leg('BUS', 'Gare routiere', 'Valfrejus', '08:15', '08:45', 'S50')] }
    expect(parseJourneys({ itineraries: [bus] }, ['Modane', 'Thabor'])[0].steps.map((s) => [s.from, s.to])).toEqual([
      ['Modane', 'Modane, gare routière'], ['Modane, gare routière', 'Valfrejus'],
    ])
    expect(parseJourneys({ itineraries: [bus] }, ['3 rue Haute, Modane', 'Thabor'])[0].steps[1].from).toBe('Gare routière')
    const town = parseJourneys({ itineraries: [it1] }, ['Lyon', 'Bellachat'], 'end')[0]
    expect(town.steps.at(-1)!.to).toBe('Les Houches - Mairie')
  })
  it("écarte les départs du lendemain, à l'heure de Paris", async () => {
    const bus = (a: string, b: string) => ({ startTime: a, endTime: b, legs: [{ mode: 'BUS', from: { name: 'A' }, to: { name: 'B' }, startTime: a, endTime: b, duration: 1800, displayName: 'S50' }] })
    const plan = { itineraries: [bus('2027-01-11T22:30:00Z', '2027-01-11T23:30:00Z'), bus('2027-01-11T23:15:00Z', '2027-01-11T23:45:00Z')], nextPageCursor: 'suite' }
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(plan)))
    const r = await searchJourneys({ from: [6.6, 45.1], to: [6.7, 45.2], names: ['A', 'B'], date: '2027-01-11', after: '20:00' })
    vi.unstubAllGlobals()
    expect(r.journeys.map((j) => [j.steps[0].departure, j.steps[0].arrival])).toEqual([['23:30', '00:30']])
    expect(r.next).toBeUndefined()
  })
  it("garde pour la suite le jour réellement interrogé, si celui voulu n'est pas publié", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 12) })
    const at = (a: string, b: string) => ({ startTime: a, endTime: b, legs: [{ mode: 'BUS', from: { name: 'A' }, to: { name: 'B' }, startTime: a, endTime: b, duration: 1800, displayName: 'S50' }] })
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const q = new URL(url).searchParams
      asked.push(`${q.get('time')!.slice(0, 10)} ${q.get('pageCursor') ?? ''}`.trim())
      if (q.get('pageCursor')) return new Response(JSON.stringify({ itineraries: [at('2027-01-08T11:00:00Z', '2027-01-08T11:30:00Z')], nextPageCursor: 'fin' }))
      if (q.get('time')!.startsWith('2027-07')) return new Response('outside of loaded timetable window', { status: 400 })
      return new Response(JSON.stringify({ itineraries: [at('2027-01-08T08:00:00Z', '2027-01-08T08:30:00Z')], nextPageCursor: 'suite' }))
    })
    const s = { from: [6.6, 45.1] as [number, number], to: [6.7, 45.2] as [number, number], names: ['A', 'B'] as [string, string], date: '2027-07-30', after: '06:00' }
    const one = await searchJourneys(s)
    const two = await searchJourneys(s, one.next)
    vi.unstubAllGlobals()
    vi.useRealTimers()
    expect([one.date, one.next]).toEqual(['2027-01-08', { cursor: 'suite', date: '2027-01-08' }])
    expect([two.date, two.journeys.length, two.next?.cursor]).toEqual(['2027-01-08', 1, 'fin'])
    expect(asked).toEqual(['2027-07-30', '2027-01-08', '2027-01-08 suite'])
  })
  it('nettoie les noms des transporteurs, et reconnaît une ville sans adresse', () => {
    expect(['Paris Gare de Lyon Hall 1 - 2', 'Annecy (Central Bus Station)', 'Gare routiere', 'CHAMONIX SUD', 'Les Houches'].map(stopName)).toEqual([
      'Paris Gare de Lyon', 'Annecy, gare routière', 'Gare routière', 'Chamonix Sud', 'Les Houches',
    ])
    expect(['Paris', 'Saint-Gervais-les-Bains', 'Rue de Lyon, Paris', 'Gare de Grenoble', '45.9, 6.8'].map(isTown)).toEqual([true, true, false, false, false])
  })
})
