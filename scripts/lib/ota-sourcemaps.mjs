/**
 * Logic for uploading a published EAS Update's Hermes bundles and source maps to Sentry, one
 * Sentry project per platform (GOO-819, decision 010). The CLI is
 * scripts/upload-ota-sourcemaps.mjs; this module holds everything that can be tested without a
 * network or a real export.
 *
 * How an OTA event finds its map: the Sentry Metro plugin (metro.config.js) writes a debug ID
 * into each `.hbc.map` and registers the same ID in the bundle as `sentry-dbid-<id>`. The SDK
 * reports it in `debug_meta`, and Sentry resolves the frame by that ID. So the maps upload with
 * `--debug-id-reference` and deliberately WITHOUT `--release` / `--dist`: an OTA event keeps its
 * store binary's release and dist, and uploading under those would collide with the store
 * build's own artifact and miss the other builds that share the runtime.
 *
 * No npm dependencies, on purpose: this is not an npm script and adds nothing to package.json,
 * which is an Expo fingerprint input.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, openSync, readSync, closeSync, readdirSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';

export const SENTRY_ORG = 'feeling-mindful';
export const SENTRY_URL = 'https://sentry.io/';
// Matches app.json (`goodparts-ios`) and plugins/withSentryAndroidProject.js
// (`goodparts-android`), the projects the store builds upload to and events report to.
export const PLATFORM_PROJECTS = Object.freeze({ ios: 'goodparts-ios', android: 'goodparts-android' });
export const PLATFORMS = Object.freeze(Object.keys(PLATFORM_PROJECTS));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METADATA_FILE = 'metadata.json';
const MAX_SEARCH_DEPTH = 6;

/**
 * Reads `fileMetadata.<platform>.bundle` from an `expo export` metadata.json and returns one
 * upload per platform. Throws unless exactly ios and android are present, each with a Hermes
 * (`.hbc`) bundle.
 */
export function planUploads(metadata, root) {
  const fileMetadata = metadata?.fileMetadata;
  if (!fileMetadata || typeof fileMetadata !== 'object') {
    throw new Error('metadata.json has no fileMetadata object');
  }
  const present = Object.keys(fileMetadata).sort();
  const expected = [...PLATFORMS].sort();
  if (present.join(',') !== expected.join(',')) {
    throw new Error(
      `metadata.json platforms are [${present.join(', ')}]; expected exactly [${expected.join(', ')}]`,
    );
  }
  return PLATFORMS.map((platform) => {
    const bundle = fileMetadata[platform]?.bundle;
    if (typeof bundle !== 'string' || !bundle.endsWith('.hbc')) {
      throw new Error(`${platform}: bundle is ${JSON.stringify(bundle)}, expected a Hermes .hbc path`);
    }
    const bundlePath = join(root, bundle);
    return { platform, project: PLATFORM_PROJECTS[platform], bundlePath, mapPath: `${bundlePath}.map` };
  });
}

/**
 * Returns the map's debug ID after checking that the bundle registers it. A map with a debug ID
 * whose bundle does not contain `sentry-dbid-<id>` uploads fine and symbolicates nothing, which
 * is exactly what shipped before GOO-819.
 */
export function assertDebugId(mapJson, hbcBuffer) {
  const debugId = mapJson?.debugId;
  if (typeof debugId !== 'string' || !UUID_RE.test(debugId)) {
    throw new Error(
      `source map has no valid debugId (${JSON.stringify(debugId)}). Metro must run the Sentry ` +
        'serializer plugin: metro.config.js has to use getSentryExpoConfig.',
    );
  }
  if (!Buffer.from(hbcBuffer).includes(`sentry-dbid-${debugId}`)) {
    throw new Error(
      `bundle does not register sentry-dbid-${debugId}, so its events carry no debug_meta and ` +
        'cannot match this map. metro.config.js must use getSentryExpoConfig from ' +
        '@sentry/react-native/metro (not plain getDefaultConfig).',
    );
  }
  return debugId;
}

/**
 * The map sentry-cli uploads: a copy with `debug_id` mirrored from `debugId`, as Sentry's own
 * expo-upload-sourcemaps script does. Never mutates the input.
 */
export function withDebugIdField(mapJson) {
  return { ...mapJson, debug_id: mapJson.debugId };
}

/**
 * Thrown when `updates_json` says an update is a roll back to embedded. That publish ships no
 * bundle, so there is nothing to upload: the CLI treats this one parse failure as fatal and
 * every other one as a warning (the ids are only logged; symbolication needs just the dist).
 */
export class RollBackToEmbeddedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RollBackToEmbeddedError';
  }
}

/**
 * Parses the update job's `updates_json` output. Refuses a roll-back-to-embedded first (with
 * RollBackToEmbeddedError), then requires one update per platform. Returns
 * `{ ios: {...}, android: {...} }` for logging.
 */
export function parseUpdatesJson(str) {
  let parsed;
  try {
    parsed = JSON.parse(str);
  } catch (error) {
    throw new Error(`updates_json is not JSON: ${error.message}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('updates_json is not an array of updates');
  }
  const rollback = parsed.find((update) => update?.isRollBackToEmbedded === true);
  if (rollback) {
    throw new RollBackToEmbeddedError(
      `${rollback.platform} update ${rollback.id} is a roll back to embedded; it has no bundle`,
    );
  }
  return Object.fromEntries(
    PLATFORMS.map((platform) => {
      const matches = parsed.filter((update) => update?.platform === platform);
      if (matches.length !== 1) {
        throw new Error(`updates_json has ${matches.length} ${platform} updates; expected 1`);
      }
      const [update] = matches;
      return [platform, { id: update.id, group: update.group, runtimeVersion: update.runtimeVersion }];
    }),
  );
}

/** The sentry-cli argv for one platform. Org, project and URL are explicit; no release/dist. */
export function sentryCliArgs({ project, bundle, map }) {
  return [
    '--url',
    SENTRY_URL,
    'sourcemaps',
    'upload',
    '--org',
    SENTRY_ORG,
    '--project',
    project,
    '--debug-id-reference',
    bundle,
    map,
  ];
}

function readMagic(path) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(4);
    const read = readSync(fd, buffer, 0, 4, 0);
    return buffer.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

function archiveKind(path) {
  const magic = readMagic(path);
  if (magic[0] === 0x1f && magic[1] === 0x8b) return 'tar.gz';
  if (magic[0] === 0x50 && magic[1] === 0x4b) return 'zip';
  if (/\.(tar\.gz|tgz)$/i.test(path)) return 'tar.gz';
  if (/\.zip$/i.test(path)) return 'zip';
  return null;
}

function extractArchive(path, kind) {
  const target = mkdtempSync(join(tmpdir(), 'ota-sourcemaps-'));
  const [command, args] =
    kind === 'zip' ? ['unzip', ['-q', path, '-d', target]] : ['tar', ['-xzf', path, '-C', target]];
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error(`could not extract ${path} with ${command}: ${result.error?.message ?? `exit ${result.status}`}`);
  }
  return target;
}

function findFiles(dir, name, depth = 0) {
  if (depth > MAX_SEARCH_DEPTH) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : findFiles(full, name, depth + 1);
    return entry.name === name ? [full] : [];
  });
}

/**
 * Returns the directory holding metadata.json. `path` is a directory or a .tar.gz/.tgz/.zip
 * archive (EAS does not document which `eas/download_artifact` yields), which is extracted into
 * a temp dir first. Exactly one metadata.json must exist under it.
 */
export function resolveDistRoot(path) {
  if (!existsSync(path)) throw new Error(`${path} does not exist`);
  let searchRoot = path;
  if (!statSync(path).isDirectory()) {
    const kind = archiveKind(path);
    if (!kind) throw new Error(`${path} is neither a directory nor a .tar.gz/.zip archive`);
    searchRoot = extractArchive(path, kind);
  }
  const found = findFiles(searchRoot, METADATA_FILE);
  if (found.length !== 1) {
    throw new Error(`expected exactly one ${METADATA_FILE} under ${searchRoot}, found ${found.length}`);
  }
  return { root: join(found[0], '..'), searchRoot };
}

/**
 * The file at `expectedPath`, or else the one file under `searchRoot` with the same basename.
 * Covers an artifact that does not keep the `_expo/static/js/<platform>/` layout. Bundle names
 * carry a content hash, so a basename match is unambiguous; more than one is refused anyway.
 */
export function locateFile(expectedPath, searchRoot) {
  if (existsSync(expectedPath)) return expectedPath;
  const matches = findFiles(searchRoot, basename(expectedPath));
  if (matches.length !== 1) {
    throw new Error(`${basename(expectedPath)}: expected 1 file under ${searchRoot}, found ${matches.length}`);
  }
  return matches[0];
}
