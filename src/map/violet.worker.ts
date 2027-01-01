import { printed, type Path, type Print } from '../lib/violet'

/** Lire les pixels prend un dixième de seconde par carré : ici, la carte continue de glisser. */
self.onmessage = ({ data }: MessageEvent<{ id: number; paths: Path[]; print: Print }>) => {
  self.postMessage({ id: data.id, lines: printed(data.paths, data.print) })
}
