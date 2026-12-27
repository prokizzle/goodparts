Copyright (C) 2026 Nick Prokesch. Licensed under the GNU Affero General Public License v3.0 only.

# GoodParts

GoodParts is a voice journal built on Internal Family Systems (IFS). You speak an entry, it is
transcribed, and a backend pipeline names the parts, people and relationships in it and writes
insights. This repository is the mobile app: one Expo app for iOS and Android, written in
TypeScript with expo-router, Zustand, Supabase, RevenueCat and Sentry.

Expo Go cannot run it. `whisper.rn` is a native module, so use a development build
(`eas build --profile development`).

## Related repositories

This repository was split out of one monorepo, with its history kept. The others from the same
split:

| Repository | What it is |
|---|---|
| `goodparts-backend` | The Supabase database, migrations and edge functions, and the pipeline worker the app talks to. It also generates the contract files the app vendors (`src/data/entry-stage-keys.ts` and the backend-owned JSON in `src/services/` and `src/data/`) and checks them for drift. |
| `goodparts-web` | The GoodParts website. |
| `becomingone` | A meditation app. |
| `simplerituals` | The Simple Rituals app. |
| `roster` | The Roster app, which runs on the device with no backend. |

`scripts/shared/` holds scripts that several of the app repositories carry a copy of: the
dependency license gate, the third-party notices generator, the native notices plugin, the Expo
fingerprint check and the local iOS build wrapper.

## Install and test

Node 22 is pinned in `mise.toml`; CI uses Node 22.23.2.

```bash
npm ci
npm run typecheck          # tsc --noEmit
npm run test:ci            # Jest with coverage; the threshold is 100% on the collected files
```

The other checks CI runs (`.github/workflows/ci.yml`), all from the repository root:

```bash
node scripts/shared/check-licenses.mjs
node --test scripts/shared/*.test.mjs scripts/*.test.mjs
node scripts/shared/check-fingerprint.mjs goodparts
node scripts/shared/generate-notices.mjs --lockfile package-lock.json \
  --modules node_modules --out src/data/third-party-notices.json --check
```

Lint with Biome, which is pinned in its own folder so it never touches the app lockfile:

```bash
(cd tools/biome && npm ci)
tools/biome/node_modules/.bin/biome lint
```

To run the app: `npm start` for the dev server, then `npm run ios` or `npm run android`.
`CLAUDE.md` and `AGENTS.md` describe the architecture, the environment variables and the build
profiles. `context/` holds the decisions and the changelog.

## License

GNU Affero General Public License v3.0 only. See `LICENSE`. The bundled fonts in `assets/fonts/`
are under the SIL Open Font License 1.1 (`assets/fonts/OFL.txt`), and the app's third-party
notices are in `src/data/third-party-notices.json`.
