/**
 * Règles du bivouac relevées à la main, zone par zone. Aucune base nationale n'existe.
 * La clé est l'identifiant INPN de la zone (`id_mnhn` dans les couches de l'IGN).
 * En cas de doute, une zone reste « à vérifier » : mieux vaut une question qu'une fausse permission.
 */
export const CHECKED = 'décembre 2026'

/** Du plus strict au plus souple. `lieux` : interdit, sauf aux emplacements prévus. */
export const STATUSES = ['interdit', 'lieux', 'verifier', 'conditions'] as const
export type Status = (typeof STATUSES)[number]

export interface Rule {
  status: Status
  text: string
  /** Texte officiel ou page du gestionnaire. */
  link: string
}

export const PARKS = 'https://parcsnationaux.fr/votre-visite/bonnes-pratiques-et-activites/le-bivouac'
/** Décrets et arrêtés de création des réserves, publiés par l'Ineris. */
const decree = (node: number) => `https://aida.ineris.fr/node/${node}`

const ALONG_TRAILS = 'Autorisé autour des refuges et le long des sentiers balisés. Camper plus longtemps est interdit.'
const AIGUILLES_ROUGES =
  'Du 1er juin au 30 septembre, de 19 h à 9 h, seulement dans les zones à réserver : lacs des Chéserys, lac du Brévent, ruines d\'Arlevé. Interdit autour du lac Blanc.'
const SIXT = 'Toléré de 19 h à 9 h, sans feu, hors des zones interdites. Certains secteurs se réservent.'
const BOOKING_74 = 'https://reserve-bivouac74.fr'

export const RULES: Record<string, Rule> = {
  // Cœurs de parcs nationaux
  FR3300001: { status: 'lieux', link: PARKS, text: 'Seulement à côté de certains refuges gardés, en été, de 19 h à 8 h. Réservation obligatoire.' },
  FR3300002: { status: 'interdit', link: PARKS, text: 'Interdit partout dans le cœur du parc.' },
  FR3300003: { status: 'conditions', link: PARKS, text: "Une nuit, de 19 h à 9 h, à plus d'une heure de marche des limites du parc ou d'une route. Des aires existent près de certains refuges." },
  FR3300004: { status: 'conditions', link: PARKS, text: 'Une nuit, de 19 h à 9 h, à moins de 50 m d\'un GR ou d\'un GRP. Certains tronçons sont interdits.' },
  FR3300005: {
    status: 'conditions', link: 'https://www.ecrins-parcnational.fr/qui-sommes-nous/reglementation/bivouac',
    text: "Une nuit, de 19 h à 9 h, petite tente, à plus d'une heure de marche des limites du cœur ou d'une route. Interdit à moins de 500 m des lacs du Lauvitel et de la Muzelle, sauf dans les zones balisées.",
  },
  FR3300006: { status: 'conditions', link: PARKS, text: "Une nuit, de 19 h à 9 h, à plus d'une heure de marche des limites du parc ou d'une route. Aux Merveilles et à Fontanalba, seulement sur les aires près des refuges." },
  FR3300007: { status: 'conditions', link: PARKS, text: "De la tombée de la nuit au lever du soleil, à plus d'une heure de marche des limites du parc ou d'une route." },
  FR3300008: { status: 'verifier', link: PARKS, text: 'Le parc amazonien a ses propres règles. À voir avec lui avant de partir.' },
  FR3300009: { status: 'conditions', link: PARKS, text: 'Du coucher du soleil à 8 h, sauf dans les secteurs où le parc le restreint.' },
  FR3300010: { status: 'interdit', link: PARKS, text: 'Interdit partout dans le cœur du parc.' },
  FR3300011: { status: 'conditions', link: PARKS, text: "D'une heure avant le coucher du soleil à une heure après son lever, au bord des chemins." },

  // Réserves de montagne et d'itinérance
  FR3600018: { status: 'lieux', link: BOOKING_74, text: AIGUILLES_ROUGES },
  FR3600103: { status: 'lieux', link: BOOKING_74, text: AIGUILLES_ROUGES },
  FR3600107: { status: 'lieux', link: BOOKING_74, text: AIGUILLES_ROUGES },
  FR3600038: { status: 'lieux', link: BOOKING_74, text: 'Interdit du 15 juin au 15 septembre, sauf sur les aires à réserver du pont de la Rollaz et de la Balme, de 19 h à 9 h.' },
  FR3600035: { status: 'conditions', link: BOOKING_74, text: SIXT },
  FR3600050: { status: 'conditions', link: BOOKING_74, text: SIXT },
  FR3600074: { status: 'conditions', link: 'https://www.parc-du-vercors.fr/sites/default/files/actualites/Accueil%20Biodiversit%C3%A9/ArreteApplicationDecretRNHPVComplet.pdf', text: 'Une nuit, de 17 h à 9 h, installation légère, sans feu. Interdit au sommet du mont Aiguille.' },
  FR3600136: { status: 'conditions', link: decree(34660), text: 'Une nuit, petite tente basse ou belle étoile. En juillet et en août, la tente est interdite : belle étoile seulement.' },
  FR3600112: { status: 'conditions', link: decree(34635), text: "Belle étoile seulement, tente et tarp interdits. Une nuit, de 19 h à 9 h, à moins de 20 m d'un sentier balisé, hors zones de quiétude (arrêté de 2017)." },
  FR3600163: { status: 'conditions', link: decree(34564), text: "Une nuit, de 18 h à 9 h, à moins de 20 m d'un sentier balisé, à plus d'une heure de marche de l'Échalp et à plus de 500 m du refuge du Viso (règle de 2023, à confirmer)." },
  FR3600007: { status: 'lieux', link: decree(34676), text: 'Seulement sur le site indiqué par les panneaux, du 1er juillet au 31 août, de 19 h à 7 h.' },
  FR3600004: { status: 'lieux', link: PARKS, text: "Seulement sur les aires de bivouac des lacs d'Orédon et d'Aubert." },
  FR3600041: { status: 'lieux', link: 'https://www.gorges-ardeche-pontdarc.fr/reserver-votre-bivouac-dans-les-gorges-de-lardeche/', text: 'Seulement sur les aires de Gaud et de Gournier, une nuit, sur réservation.' },
  FR3600153: { status: 'lieux', link: decree(34614), text: 'Interdit en dehors du refuge de la Grande Goutte.' },
  FR3600082: { status: 'conditions', link: decree(34597), text: ALONG_TRAILS },
  FR3600083: { status: 'conditions', link: decree(34598), text: 'Autorisé autour des refuges et le long du GR. Camper plus longtemps est interdit.' },
  FR3600084: { status: 'conditions', link: decree(34599), text: ALONG_TRAILS },
  FR3600081: { status: 'conditions', link: decree(34595), text: ALONG_TRAILS },
  FR3600145: { status: 'conditions', link: decree(34673), text: 'Autorisé par le décret de la réserve, sauf interdiction du préfet. Camper plus longtemps est interdit.' },
  FR3600105: { status: 'interdit', link: 'https://www.sancy.com/decouvrir/toutes-les-communes/chambon-sur-lac/reserve-naturelle-vallee-chaudefour/', text: 'Le bivouac et le feu sont interdits dans la réserve.' },
  FR3600165: { status: 'interdit', link: decree(34684), text: 'Interdit dans la réserve, sauf mission scientifique autorisée.' },
}

/** Réserves dont le décret interdit le bivouac en toutes lettres : zone et page du décret. */
const FORBIDDEN: Record<string, number> = {
  FR3600169: 34690, FR3600118: 34643, FR3600078: 34678, FR3600152: 34612, FR3600126: 34645, FR3600154: 34615,
  FR3600110: 34625, FR3600099: 34611, FR3600167: 34686, FR3600108: 34633, FR3600150: 34620, FR3600033: 34613,
  FR3600030: 34554, FR3600159: 34558, FR3600141: 34670, FR3600025: 34671, FR3600023: 34570, FR3600034: 34566,
  FR3600026: 34577, FR3600166: 34685, FR3600125: 34644,
}

/** Réserves dont le décret interdit de camper, sans dire clairement ce qu'il en est du bivouac. */
const NO_CAMPING: Record<string, number> = {
  FR3600067: 34588, FR3600135: 34656, FR3600043: 34639, FR3600137: 34661, FR3600098: 34610, FR3600097: 34609,
  FR3600101: 34628, FR3600106: 34632, FR3600109: 34621, FR3600133: 34655, FR3600142: 34672, FR3600162: 34683,
  FR3600138: 34664, FR3600155: 34616, FR3600157: 34680, FR3600048: 34582, FR3600046: 34584, FR3600001: 34619,
  FR3600123: 34551, FR3600121: 34547, FR3600131: 34548, FR3600134: 34549, FR3600095: 34605, FR3600160: 34682,
  FR3600116: 34638, FR3600077: 34679, FR3600060: 34559, FR3600100: 34626, FR3600086: 34600, FR3600089: 34604,
  FR3600066: 34563, FR3600054: 34593, FR3600102: 34630, FR3600093: 34668, FR3600094: 34689, FR3600144: 34688,
  FR3600149: 34623, FR3600158: 34681, FR3600115: 34636, FR3600168: 34699, FR3600088: 34601, FR3600124: 34541,
}

for (const [id, node] of Object.entries(FORBIDDEN))
  RULES[id] = { status: 'interdit', link: decree(node), text: 'Le décret de la réserve interdit le camping et le bivouac.' }
for (const [id, node] of Object.entries(NO_CAMPING))
  RULES[id] = { status: 'verifier', link: decree(node), text: "Le décret de la réserve interdit de camper sous tente. S'il existe une exception pour le bivouac, seule la réserve peut le dire." }
