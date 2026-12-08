// Versioned, crash-safe data migrations + update detection. Pure (backend injected).
//
// `@holysic/app_meta_v1` remembers the data schema the saved data is in and the build that last
// ran. On launch:
//
//  • fresh install            → nothing to migrate, stamp the current schema
//  • update (new build)       → snapshot backups of the important keys, run every migration the
//                               data hasn't had yet, in order, saving progress after each one
//                               (a crash mid-way resumes where it stopped), then run the
//                               "after update" chores (re-point files into the new container…)
//  • older build installed    → the data is from a newer schema: run nothing, keep the newer
//    over a newer one           schema number, so going forward again doesn't redo or undo work
//  • a migration throws       → stop the chain there (later steps may depend on it), keep the
//                               app running on the data as it is, log it, retry next launch

import type { Durable } from './durable';
import { isPlainObject } from './durable';

export const META_KEY = '@holysic/app_meta_v1';

export interface AppMeta {
  schema: number;
  /** highest schema any build has written (survives a downgrade) */
  highestSchema: number;
  build: string;
  version: string;
  firstSeenAt: number;
  lastLaunchAt: number;
  /** when the current build was first launched */
  updatedAt?: number;
  prevBuild?: string;
  prevVersion?: string;
  launches: number;
  /** last few notable events (migrations, repairs, downgrades), newest first */
  log: string[];
}

export interface Migration {
  /** schema number the data is in after this step */
  to: number;
  name: string;
  run(): Promise<void>;
}

export interface BootReport {
  firstRun: boolean;
  updated: boolean;
  downgraded: boolean;
  fromBuild?: string;
  fromVersion?: string;
  migrated: string[];
  errors: string[];
  meta: AppMeta;
}

const isMeta = (v: unknown): v is AppMeta =>
  isPlainObject(v) && typeof v.schema === 'number' && typeof v.build === 'string';

export async function runBoot(
  durable: Durable,
  o: {
    schema: number;
    build: string;
    version: string;
    migrations: Migration[];
    /** is there any saved data at all (a build from before app_meta existed)? */
    hasLegacyData: () => Promise<boolean>;
    /** keys to back up before anything changes */
    critical: { key: string; validate?: (v: unknown) => boolean }[];
    /** chores after every build change (each one isolated) */
    afterUpdate?: { name: string; run(): Promise<void> }[];
    now?: () => number;
  }
): Promise<BootReport> {
  const now = o.now ?? Date.now;
  const t = now();
  const migrated: string[] = [];
  const errors: string[] = [];
  const { value: saved } = await durable.read<AppMeta | null>(META_KEY, {
    fallback: null,
    validate: (v) => v === null || isMeta(v),
    backup: true,
  });

  let meta: AppMeta;
  let firstRun = false;
  if (saved) {
    meta = { ...saved, log: Array.isArray(saved.log) ? saved.log : [] };
  } else {
    const legacy = await o.hasLegacyData().catch(() => true);
    firstRun = !legacy;
    meta = {
      // data from a build before migrations existed starts at 0 and gets every step
      schema: legacy ? 0 : o.schema,
      highestSchema: legacy ? 0 : o.schema,
      build: legacy ? 'legacy' : o.build,
      version: legacy ? '' : o.version,
      firstSeenAt: t,
      lastLaunchAt: t,
      launches: 0,
      log: [],
    };
  }
  const note = (s: string) => {
    meta.log = [`${new Date(t).toISOString().slice(0, 16)} ${s}`, ...meta.log].slice(0, 20);
  };
  const save = () => durable.write(META_KEY, meta);

  const buildChanged = !firstRun && meta.build !== o.build;
  const downgraded = meta.schema > o.schema;
  const fromBuild = buildChanged ? meta.build : undefined;
  const fromVersion = buildChanged ? meta.version : undefined;

  if (downgraded) {
    note(
      `older build ${o.build} on schema ${meta.schema} data (knows ${o.schema}) — no migrations`
    );
  }

  if (!downgraded && (buildChanged || meta.schema < o.schema)) {
    await durable.snapshot(o.critical);
    const steps = [...o.migrations]
      .filter((m) => m.to > meta.schema && m.to <= o.schema)
      .sort((a, b) => a.to - b.to);
    for (const m of steps) {
      try {
        await m.run();
        meta.schema = m.to;
        meta.highestSchema = Math.max(meta.highestSchema || 0, m.to);
        migrated.push(m.name);
        note(`migrated → ${m.to} (${m.name})`);
        await save();
      } catch (e: any) {
        const msg = `${m.name}: ${String(e?.message || e)}`;
        errors.push(msg);
        note(`migration failed ${msg}`);
        break;
      }
    }
  }

  if (buildChanged) {
    for (const c of o.afterUpdate || []) {
      try {
        await c.run();
      } catch (e: any) {
        errors.push(`${c.name}: ${String(e?.message || e)}`);
      }
    }
    note(`build ${fromBuild} → ${o.build}`);
    meta.prevBuild = fromBuild;
    meta.prevVersion = fromVersion;
    meta.updatedAt = t;
  }

  meta.build = o.build;
  meta.version = o.version;
  meta.lastLaunchAt = t;
  meta.launches = (meta.launches || 0) + 1;
  meta.highestSchema = Math.max(meta.highestSchema || 0, meta.schema);
  await save();

  return {
    firstRun,
    updated: buildChanged,
    downgraded,
    fromBuild,
    fromVersion,
    migrated,
    errors,
    meta,
  };
}
