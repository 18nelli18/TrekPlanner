import type { CameraOptions, IControl, Map as GlMap } from 'maplibre-gl'

const PITCH = 60
/** Le relief est un peu forcé : vu de haut, il paraît toujours plus plat qu'à pied. */
export const EXAGGERATION = 1.2
const NEEDLE =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.500 13.200 10H6.800z" fill="#c4161c" stroke="none"/><path d="M10 17.500 6.800 10h6.400z" fill="#8d95a0" stroke="none"/></svg>'

/** Bouton « 3D », au-dessus du zoom. En relief, une boussole le rejoint pour remettre le nord en haut. */
export class Relief implements IControl {
  private map!: GlMap
  private box = document.createElement('div')
  private toggle = document.createElement('button')
  private compass = document.createElement('button')
  private on = false

  onAdd(map: GlMap): HTMLElement {
    this.map = map
    this.box.className = 'maplibregl-ctrl maplibregl-ctrl-group relief'
    this.compass.type = this.toggle.type = 'button'
    this.compass.title = 'Remettre le nord en haut'
    this.compass.setAttribute('aria-label', this.compass.title)
    this.compass.innerHTML = NEEDLE
    this.compass.addEventListener('click', () => map.easeTo({ bearing: 0 }))
    this.toggle.textContent = '3D'
    this.toggle.addEventListener('click', () => this.set(!this.on))
    this.box.append(this.compass, this.toggle)
    map.on('rotate', this.turn)
    this.gestures(false)
    this.label()
    return this.box
  }

  onRemove() {
    this.map.off('rotate', this.turn)
    this.box.remove()
  }

  private turn = () => {
    ;(this.compass.firstElementChild as SVGElement).style.transform = `rotate(${-this.map.getBearing()}deg)`
  }

  private label() {
    this.compass.hidden = !this.on
    this.toggle.setAttribute('aria-pressed', String(this.on))
    this.toggle.title = this.on ? 'Revenir à la carte à plat' : 'Voir la carte en relief'
    this.toggle.setAttribute('aria-label', `3D : ${this.toggle.title.toLowerCase()}`)
  }

  /** À plat, la carte garde le nord en haut : aucun geste ne la fait tourner. */
  private gestures(on: boolean) {
    const { dragRotate, touchPitch, touchZoomRotate, keyboard } = this.map
    dragRotate[on ? 'enable' : 'disable']()
    touchPitch[on ? 'enable' : 'disable']()
    touchZoomRotate[on ? 'enableRotation' : 'disableRotation']()
    keyboard[on ? 'enableRotation' : 'disableRotation']()
  }

  get active() {
    return this.on
  }

  private turnTo(on: boolean) {
    this.on = on
    this.label()
    this.gestures(on)
  }

  /** Dresse le relief sans bouger la caméra, pour qui la conduit ensuite. */
  raise() {
    this.turnTo(true)
    this.map.setMaxPitch(75)
    this.map.setTerrain({ source: 'relief', exaggeration: EXAGGERATION })
  }

  /** Revient à plat en rejoignant cette vue. */
  lower(to?: CameraOptions) {
    this.set(false, to)
  }

  /** Revient à plat d'un coup. */
  flatten() {
    this.turnTo(false)
    this.map.stop()
    this.map.setTerrain(null)
    this.map.jumpTo({ pitch: 0, bearing: 0 })
    this.map.setMaxPitch(0)
  }

  private set(on: boolean, to?: CameraOptions) {
    const { map } = this
    this.turnTo(on)
    // Finir le mouvement en cours, pour que le prochain « moveend » soit bien celui du retour à plat.
    map.stop()
    if (on) {
      this.raise()
      map.easeTo({ pitch: PITCH, duration: 900 })
      return
    }
    map.once('moveend', () => {
      if (this.on) return
      map.setTerrain(null)
      map.setMaxPitch(0)
      if (map.getBearing()) map.setBearing(0)
    })
    map.easeTo({ ...to, pitch: 0, bearing: 0, duration: to ? 1100 : 700 })
  }
}
