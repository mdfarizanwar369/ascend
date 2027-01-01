/** Reads the files described in docs/FORMAT.md. */

export type Sex = 'male' | 'female'
export type Vec3 = [number, number, number]

export interface Framing {
  center: Vec3
  from: Vec3
  height: number
  width: number
  radius?: number
}

export interface Header {
  layout: Record<string, [offset: number, bytes: number]>
  counts: number[]
  colors: number[]
}

export interface ClipHeader extends Header {
  rig: string
  rigHash: string
  fps: number
  steps: number[][]
  paths: Record<string, string>
  offsets?: string[]
  timings?: Record<string, string>
  overheadSwitch?: string
  prop?: string
  propJoints?: string[]
  stationary?: string
  /** Machines that stand still: name, position, and turn as a quaternion. */
  pieces?: [string, number, number, number, number, number, number, number][]
  /** Machine parts that move as they are. Their places are in the section `<path>Rigid`. */
  rigid?: string[]
  parts?: number[][]
  /** Height of a water surface. */
  water?: number
  shadows?: [number, number, number, number][]
  bounds?: [Vec3, Vec3]
  camera: Framing
  guides?: Record<string, Framing>
}

export interface RigHeader extends Header {
  joints: string[]
}

type Numbers = Float32Array | Uint16Array | Uint8Array
type Maker<T extends Numbers> = {
  new (buffer: ArrayBuffer, offset: number, length: number): T
  BYTES_PER_ELEMENT: number
}

const coverageModelCache = new Map<string, Promise<CoverageModel>>();
type CoverageModel = {
  framing: Framing;
  positions: Float32Array;
  normals: Float32Array;
  uv: Uint16Array;
  indices: Uint16Array;
};

/** Reads one gzip-compressed resting pose. Workout playback continues to use the animated rig. */
export function readCoverageModel(url: string) {
  const cached = coverageModelCache.get(url);
  if (cached) return cached;
  const model = get(url).then(async response => {
    if (!response.body) throw new Error("Coverage model is empty");
    const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const header = new DataView(bytes);
    if (bytes.byteLength < 16 || header.getUint32(0) !== 0x41435631) throw new Error("Invalid coverage model");
    const offset = header.getUint32(4, true);
    if (offset < 16 || offset % 4 || offset > bytes.byteLength) throw new Error("Invalid coverage header");
    const { framing, vertices, indices: count } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, offset - 8))) as {
      framing: Framing; vertices: number; indices: number;
    };
    if (!Number.isInteger(vertices) || vertices <= 0 || vertices > 65536 || !Number.isInteger(count) ||
        count <= 0 || count % 3 || offset + vertices * 14 + count * 2 !== bytes.byteLength) {
      throw new Error("Invalid coverage geometry");
    }
    const positions = Float32Array.from(new Int16Array(bytes, offset, vertices * 3), value => value / 10000);
    const packed = new Int8Array(bytes, offset + vertices * 6, vertices * 4);
    const normals = Float32Array.from({ length: vertices * 3 }, (_, i) => packed[i + Math.floor(i / 3)] / 127);
    const uv = new Uint16Array(bytes, offset + vertices * 10, vertices * 2);
    const indices = new Uint16Array(bytes, offset + vertices * 14, count);
    return { framing, positions, normals, uv, indices };
  });
  coverageModelCache.set(url, model);
  void model.catch(() => { if (coverageModelCache.get(url) === model) coverageModelCache.delete(url); });
  return model;
}

export class Asset<H extends Header = Header> {
  constructor(
    readonly header: H,
    private readonly bytes: ArrayBuffer,
    private readonly start = 0,
  ) {}

  has(key: string) {
    return key in this.header.layout
  }

  array<T extends Numbers>(key: string, Type: Maker<T>): T {
    const span = this.header.layout[key]
    if (!span) throw new Error(`Missing section "${key}"`)
    const [offset, size] = span
    const from = this.start + offset
    if (offset < 0 || from + size > this.bytes.byteLength || size % Type.BYTES_PER_ELEMENT) {
      throw new Error(`Damaged section "${key}"`)
    }
    return new Type(this.bytes, from, size / Type.BYTES_PER_ELEMENT)
  }

  floats(key: string) {
    return this.array(key, Float32Array)
  }
}

/** A clip is one file: "TTF1", the payload offset, a JSON header, the payload. */
export function readClip(bytes: ArrayBuffer): Asset<ClipHeader> {
  const view = new DataView(bytes)
  if (bytes.byteLength < 16 || view.getUint32(0) !== 0x54544631) throw new Error('Not a TTF1 clip')
  const start = view.getUint32(4, true)
  if (start < 16 || start % 16 || start >= bytes.byteLength) throw new Error('Damaged TTF1 clip')
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, start - 8))) as ClipHeader
  return new Asset(header, bytes, start)
}

async function get(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} for ${url}`)
  return response
}

/** Fetches clips, and keeps the rigs and equipment that many clips share. */
export class Library {
  private readonly shared = new Map<string, Promise<Asset>>()
  private readonly clips = new Map<string, Promise<Asset<ClipHeader>>>()
  private readonly skins = new Map<Sex, Promise<HTMLImageElement>>()

  constructor(readonly base: string, private readonly skinFormat = 'jpg') {}

  clip(id: string, sex: Sex) {
    const key = `${id}-${sex}`
    return this.remember(this.clips, key, 12, async () =>
      readClip(await (await get(`${this.base}/clips/${key}.bin`)).arrayBuffer()))
  }

  rig(name: string) {
    return this.pair('rigs', name) as Promise<Asset<RigHeader>>
  }

  equipment(name: string) {
    return this.pair('equipment', name)
  }

  skin(sex: Sex) {
    return this.remember(this.skins, sex, 2, async () => {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.src = `${this.base}/skins/${sex}.${this.skinFormat}`
      await image.decode()
      return image
    })
  }

  private pair(folder: string, name: string) {
    const path = `${this.base}/${folder}/${name}`
    return this.remember(this.shared, path, 24, async () => {
      const [header, bytes] = await Promise.all([
        get(`${path}.json`).then((r) => r.json() as Promise<Header>),
        get(`${path}.bin`).then((r) => r.arrayBuffer()),
      ])
      return new Asset(header, bytes)
    })
  }

  private remember<Key, Value>(cache: Map<Key, Promise<Value>>, key: Key, limit: number, load: () => Promise<Value>) {
    const existing = cache.get(key)
    if (existing) {
      cache.delete(key)
      cache.set(key, existing)
      return existing
    }
    const asset = load()
    cache.set(key, asset)
    if (cache.size > limit) {
      const oldest = cache.keys().next()
      if (!oldest.done) cache.delete(oldest.value)
    }
    void asset.catch(() => { if (cache.get(key) === asset) cache.delete(key) })
    return asset
  }
}
