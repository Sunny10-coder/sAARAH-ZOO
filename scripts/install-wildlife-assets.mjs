import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = fileURLToPath(new URL('../public/assets/', import.meta.url));
const source = 'https://vinish.dev/free-3d-models/wildlife';
const base = 'https://models.vinish.dev/wildlife/';
// Pinned to the five GLBs downloaded and validated by GitHub CI on 2026-12-03.
const expected = {
  elephant: '80b9b95eb6fe02681b47275a8c66294b235dea32d6e9fdac058e315efca9b4ce',
  giraffe: 'ab9db93c6eb1dbb18788c2516260c13d3ba47aab709adf3a74115fae030802f9',
  zebra: 'b733453100fa69afbb60ee38681de529ff0e4374be7f322445ff04e394688932',
  rhino: '2c1c2a893aebc187022faf51cbd5f323282bda5403d2261bf659a95043ef7865',
  lion: '01d2048b6e24f6ac900357d4afee5497d7df4f9d0fc141dffd8c7ab07f8753e0',
};
const species = Object.keys(expected);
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
  if (sha256 !== expected[id]) throw Error(`${id}: SHA-256 mismatch; verify the source and license before updating the pin`);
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
