#!/usr/bin/env node
/**
 * Uploads a published OTA update's Hermes bundles and source maps to Sentry, each platform to
 * its own project: ios -> goodparts-ios, android -> goodparts-android (GOO-819, decision 010).
 *
 *   node scripts/upload-ota-sourcemaps.mjs check  <export dir>
 *   node scripts/upload-ota-sourcemaps.mjs upload <artifact dir or archive>
 *
 * `check` validates only: both platforms present, each map carries a debug ID and its bundle
 * registers it. ci.yml runs it against the PR's `expo export`, so a Metro change that drops the
 * Sentry serializer fails the PR rather than the post-publish job.
 *
 * `upload` runs in the `upload_sourcemaps` job of .eas/workflows/publish-production-update.yml,
 * against the `dist` the update job published (handed over as the `ota-dist` artifact). It
 * needs SENTRY_AUTH_TOKEN (never printed) and reads UPDATES_JSON for the log only: unreadable, it
 * is a warning; a roll back to embedded (no bundle) is fatal. Org and project
 * go on each sentry-cli command, so no SENTRY_ORG / SENTRY_PROJECT is read or needed. The
 * artifact is never modified: each platform's bundle and rewritten map are copied to a temp dir.
 *
 * Every platform is attempted before exiting; the exit code is 1 if any failed. Not an npm
 * script on purpose: package.json's `scripts` is an Expo fingerprint input.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RollBackToEmbeddedError,
  assertDebugId,
  locateFile,
  parseUpdatesJson,
  planUploads,
  resolveDistRoot,
  sentryCliArgs,
  withDebugIdField,
} from './lib/ota-sourcemaps.mjs';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Lockfile-pinned (@sentry/cli via @sentry/react-native); never `npx -y`.
const SENTRY_CLI = join(APP_ROOT, 'node_modules', '.bin', 'sentry-cli');
const USAGE = 'usage: upload-ota-sourcemaps.mjs <check|upload> <export dir | artifact path>';

function inspectPlatform(entry, searchRoot) {
  const bundlePath = locateFile(entry.bundlePath, searchRoot);
  const mapPath = locateFile(entry.mapPath, searchRoot);
  const map = JSON.parse(readFileSync(mapPath, 'utf8'));
  const debugId = assertDebugId(map, readFileSync(bundlePath));
  return { ...entry, bundlePath, mapPath, map, debugId };
}

function stageForUpload(inspected) {
  const dir = mkdtempSync(join(tmpdir(), `ota-sourcemaps-${inspected.platform}-`));
  const bundle = join(dir, basename(inspected.bundlePath));
  const map = `${bundle}.map`;
  copyFileSync(inspected.bundlePath, bundle);
  writeFileSync(map, JSON.stringify(withDebugIdField(inspected.map)));
  return { bundle, map };
}

function describeUpdate(update) {
  return update ? ` update=${update.id} group=${update.group} runtimeVersion=${update.runtimeVersion}` : '';
}

/**
 * The update ids for the log. Only a roll back to embedded is fatal (it published no bundle);
 * any other unreadable updates_json is a labelled warning, because symbolication depends only on
 * the dist's bytes and debug IDs, and an EAS output-shape change must not cost the maps.
 */
function readUpdates(updatesJson, log) {
  try {
    return parseUpdatesJson(updatesJson ?? '');
  } catch (e) {
    if (e instanceof RollBackToEmbeddedError) throw e;
    log(`WARNING: updates_json unreadable (${e.message}); continuing without update ids`);
    return {};
  }
}

/**
 * Runs the CLI. Dependencies are injectable so the test can drive `upload` without Sentry.
 * Returns the exit code.
 */
export function run({ argv, env, spawn = spawnSync, log = console.log, error = console.error }) {
  const [mode, target] = argv;
  if (!['check', 'upload'].includes(mode) || !target) {
    error(USAGE);
    return 2;
  }
  const banner = mode === 'upload' ? 'OTA SOURCE MAP UPLOAD FAILED' : 'OTA SOURCE MAP CHECK FAILED';

  let plan;
  let updates = {};
  try {
    if (mode === 'upload' && !env.SENTRY_AUTH_TOKEN) {
      throw new Error('SENTRY_AUTH_TOKEN is not set (it comes from the production EAS environment)');
    }
    if (mode === 'upload') updates = readUpdates(env.UPDATES_JSON, log);
    const { root, searchRoot } = resolveDistRoot(target);
    const metadata = JSON.parse(readFileSync(join(root, 'metadata.json'), 'utf8'));
    plan = planUploads(metadata, root).map((entry) => ({ entry, searchRoot }));
  } catch (e) {
    error(`${banner} [all]: ${e.message}`);
    return 1;
  }

  let failed = 0;
  for (const { entry, searchRoot } of plan) {
    try {
      const inspected = inspectPlatform(entry, searchRoot);
      log(
        `[${entry.platform}] project=${entry.project} debugId=${inspected.debugId}` +
          `${describeUpdate(updates[entry.platform])} bundle=${basename(inspected.bundlePath)}`,
      );
      if (mode === 'upload') {
        const staged = stageForUpload(inspected);
        const result = spawn(SENTRY_CLI, sentryCliArgs({ project: entry.project, ...staged }), {
          stdio: 'inherit',
          env,
        });
        if (result.error || result.status !== 0) {
          throw new Error(`sentry-cli ${result.error ? result.error.message : `exited ${result.status}`}`);
        }
        log(`[${entry.platform}] uploaded to ${entry.project}`);
      }
    } catch (e) {
      failed += 1;
      error(`${banner} [${entry.platform}]: ${e.message}`);
    }
  }
  if (failed === 0) log(mode === 'upload' ? 'OTA source maps uploaded for ios and android.' : 'OTA source maps OK for ios and android.');
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = run({ argv: process.argv.slice(2), env: process.env });
}
