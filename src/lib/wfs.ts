import { fetchJson, queue, retry } from './net'

const ROOT = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326'
const net = queue(5)

export const patient = <T>(url: string): Promise<T> => retry(() => net(() => fetchJson<T>(url, {}, 20000)))

/** Objets d'une couche vectorielle de l'IGN, filtrés en CQL. */
export const features = <P, G>(layer: string, filter: string, { fields = '', count = 500 } = {}) =>
  patient<{ features: { properties: P; geometry: G }[] }>(
    `${ROOT}&TYPENAMES=${layer}&COUNT=${count}${fields && `&PROPERTYNAME=${fields}`}&CQL_FILTER=${encodeURIComponent(filter)}`,
  ).then((r) => r.features)
