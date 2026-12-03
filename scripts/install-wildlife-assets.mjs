import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = fileURLToPath(new URL('../public/assets/', import.meta.url));
const source = 'https://vinish.dev/free-3d-models/wildlife';
const base = 'https://models.vinish.dev/wildlife/';
const species = ['elephant', 'giraffe', 'zebra', 'rhino', 'lion'];
await mkdir(dir, { recursive: true });
const manifestPath = path.join(dir, 'manifest.json');
const oldManifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const next = { ...oldManifest };
const inventory = [];
for (const id of species) {
  const file = id + '.glb';
  const url = base + file;
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw Error(`${id}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length < 20 || data.length > 10 * 1024 * 1024 || data.toString('ascii', 0, 4) !== 'glTF' || data.readUInt32LE(4) !== 2 || data.readUInt32LE(8) !== data.length) throw Error(`${id}: invalid GLB 2.0`);
  const jsonLength = data.readUInt32LE(12);
  if (data.readUInt32LE(16) !== 0x4E4F534A || jsonLength + 20 > data.length) throw Error(`${id}: invalid JSON chunk`);
  const gltf = JSON.parse(data.toString('utf8', 20, 20 + jsonLength));
  if (!gltf.meshes?.length || !gltf.animations?.length) throw Error(`${id}: missing mesh or animation clips`);
  if ([...(gltf.buffers ?? []), ...(gltf.images ?? [])].some(x => x.uri && !x.uri.startsWith('data:'))) throw Error(`${id}: external dependencies not allowed`);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const dest = path.join(dir, file);
  await writeFile(dest + '.tmp', data);
  await rename(dest + '.tmp', dest);
  next[id] = { file, license: 'CC-BY-4.0', source, scale: 1, ...(id === 'lion' ? { adultMaleOnly: true } : {}) };
  inventory.push({ species: id, url, bytes: data.length, sha256, animations: gltf.animations.map(a => a.name ?? '') });
  console.log(`Installed ${id}: ${data.length} bytes`);
}
await writeFile(manifestPath + '.tmp', JSON.stringify(next, null, 2) + '\n');
await rename(manifestPath + '.tmp', manifestPath);
await writeFile(path.join(dir, 'wildlife-inventory.json'), JSON.stringify({ author: 'vinish.dev', source, license: 'https://creativecommons.org/licenses/by/4.0/', files: inventory }, null, 2) + '\n');
console.log('Local models installed. Run npm run build to include them in the offline PWA.');
