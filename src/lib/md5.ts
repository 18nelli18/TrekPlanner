/** MD5 : Wikimedia range ses images dans des dossiers nommés d'après l'empreinte du nom de fichier. */
const SHIFT = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const SINE = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0)

export function md5(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const words = new Int32Array((((bytes.length + 8) >> 6) + 1) * 16)
  bytes.forEach((b, i) => (words[i >> 2] |= b << ((i % 4) * 8)))
  words[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8)
  words[words.length - 2] = bytes.length * 8

  const sum = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476])
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d] = sum
    for (let i = 0; i < 64; i++) {
      const round = i >> 4
      const mix = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round]
      const at = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16
      const x = (a + mix + SINE[i] + words[block + at]) | 0
      const s = SHIFT[round * 4 + (i % 4)]
      ;[a, d, c, b] = [d, c, b, (b + ((x << s) | (x >>> (32 - s)))) | 0]
    }
    sum[0] += a
    sum[1] += b
    sum[2] += c
    sum[3] += d
  }
  return Array.from(new Uint8Array(sum.buffer), (b) => b.toString(16).padStart(2, '0')).join('')
}
