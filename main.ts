// A working best-game-01 entry (Node 22, standard library only): the game is this directory's
// game/ folder, plain static files a desktop browser loads offline (game/index.html and its ES
// modules, no library and no network request), and the program hands it in. It copies game/ and
// screenshots/ from beside this file to /output and writes /output/dossier.json, the summary the
// judge reads, with the vendored make.fun library. A starting point, not a winner: Block Dodger, a
// plain 2D canvas game where a paddle dodges falling blocks and catches coins, with a title screen,
// score, lives and levels, game over and restart, flat colours and no sound. Build your own game
// (any genre, any library you vendor under game/, or none), put your 3 or 4 PNG or JPEG screenshots
// in screenshots/ (the first by name is the cover) and run it.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// ---- pre-flight validation: this entry's own addition ----
// Before the dossier is built, walk the same tree the hand-in just copied and report, in plain
// words, anything the gate would refuse — while there is still time to fix it in a local run.
// The check is read-only and never stops the hand-in: it only logs, one line per finding plus a
// summary. It re-derives the gate's caps from the same numbers the refusal block below uses.
{
  const pfLog: string[] = [];
  const pfWarn = (line: string): void => {
    pfLog.push(`pre-flight warning: ${line}`);
  };
  const pfGameDir = join(here, 'game');
  const pfShotsDir = join(here, 'screenshots');
  const pfIsDir = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const pfList = (path: string): string[] => {
    try {
      return readdirSync(path);
    } catch {
      return [];
    }
  };

  // Every file under game/, with its size: the gate counts these against its caps.
  const pfFiles: { rel: string; bytes: number }[] = [];
  const pfWalk = (rel: string): void => {
    for (const name of pfList(rel === '' ? pfGameDir : join(pfGameDir, rel))) {
      const child = rel === '' ? name : `${rel}/${name}`;
      const full = join(pfGameDir, child);
      let st: ReturnType<typeof lstatSync>;
      try {
        st = lstatSync(full);
      } catch {
        pfWarn(`game/${child} cannot be stated`);
        continue;
      }
      if (st.isDirectory()) pfWalk(child);
      else if (st.isFile()) pfFiles.push({ rel: child, bytes: st.size });
      else pfWarn(`game/${child} is not a plain file or directory`);
      if (Buffer.byteLength(child) > 1000) pfWarn(`game/${child} has a path over 1,000 bytes`);
    }
  };
  if (!pfIsDir(pfGameDir)) pfWarn('game/ is missing: there is nothing to hand in');
  else pfWalk('');
  const pfTotalBytes = pfFiles.reduce((sum, f) => sum + f.bytes, 0);
  if (pfFiles.length > 993) pfWarn(`game/ holds ${pfFiles.length} files and directories (the gate allows 993)`);
  if (pfTotalBytes > 50331648) pfWarn(`game/ totals ${pfTotalBytes} bytes (the gate allows 50,331,648)`);
  const pfIndex = pfFiles.find((f) => f.rel === 'index.html');
  if (pfIsDir(pfGameDir) && pfIndex === undefined) pfWarn('game/index.html is missing');
  if (pfIndex !== undefined && pfIndex.bytes > 1048576) pfWarn('game/index.html is over 1 MiB');

  // The references index.html names: every src/href must stay inside game/ and exist there.
  if (pfIndex !== undefined) {
    const pfFd = openSync(join(pfGameDir, 'index.html'), 'r');
    const pfBuf = Buffer.alloc(Math.min(pfIndex.bytes, 1048576));
    try {
      readSync(pfFd, pfBuf, 0, pfBuf.length, 0);
    } finally {
      closeSync(pfFd);
    }
    const pfHtml = pfBuf.toString('utf8');
    const pfRefs = [...pfHtml.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)].map((m) => m[1]!);
    let pfChecked = 0;
    for (const ref of pfRefs) {
      if (ref.startsWith('data:') || ref.startsWith('#')) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) {
        pfWarn(`index.html loads ${ref} from outside game/`);
        continue;
      }
      pfChecked += 1;
      const pfTarget = ref.startsWith('/') ? ref.slice(1) : ref.replace(/^\.\//, '');
      if (!existsSync(join(pfGameDir, pfTarget))) pfWarn(`index.html references ${ref}, which is not in game/`);
    }
    pfLog.push(`pre-flight: index.html references checked: ${pfChecked}`);
  }

  // A rough dossier headroom estimate: source text under game/ counts toward the text cap.
  const pfSourceBytes = pfFiles
    .filter((f) => /\.(html|js|mjs|css|json)$/.test(f.rel) && !f.rel.includes('/vendor/') && !/\.min\.(js|mjs|css)$/.test(f.rel))
    .reduce((sum, f) => sum + f.bytes, 0);
  pfLog.push(`pre-flight: game source text about ${pfSourceBytes} bytes (the dossier shows at most 163,840)`);
  if (pfSourceBytes > 163840) pfWarn('game source text exceeds the dossier cap: the judge will see it cut');

  // The screenshots: 3 or 4 of them, PNG or JPEG by their first bytes, each at most 256 KiB.
  const pfShots = pfIsDir(pfShotsDir) ? pfList(pfShotsDir).filter((n) => !n.startsWith('.')).sort() : [];
  if (pfShots.length < 3 || pfShots.length > 4) pfWarn(`screenshots/ holds ${pfShots.length} images (3 or 4 expected)`);
  for (const name of pfShots) {
    const full = join(pfShotsDir, name);
    const st = lstatSync(full);
    if (st.size > 262144) pfWarn(`screenshots/${name} is ${st.size} bytes (max 262,144)`);
    const head = Buffer.alloc(3);
    const fd = openSync(full, 'r');
    try {
      readSync(fd, head, 0, 3, 0);
    } finally {
      closeSync(fd);
    }
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e;
    const isJpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpg) pfWarn(`screenshots/${name} is neither a PNG nor a JPEG`);
  }

  // shots.json, when present, should name exactly the screenshots on disk.
  const pfShotsJson = join(here, 'shots.json');
  if (existsSync(pfShotsJson)) {
    try {
      const pfFd = openSync(pfShotsJson, 'r');
      const pfBuf = Buffer.alloc(lstatSync(pfShotsJson).size);
      try {
        readSync(pfFd, pfBuf, 0, pfBuf.length, 0);
      } finally {
        closeSync(pfFd);
      }
      const pfPlan = JSON.parse(pfBuf.toString('utf8')) as { name?: string }[];
      const pfNamed = pfPlan.map((s) => s.name).filter((n): n is string => typeof n === 'string').sort();
      if (JSON.stringify(pfNamed) !== JSON.stringify(pfShots)) pfWarn('shots.json names do not match the files in screenshots/');
    } catch {
      pfWarn('shots.json is not readable JSON');
    }
  }

  console.log(`pre-flight: game/ ${pfFiles.length} files, ${pfTotalBytes} bytes; screenshots/ ${pfShots.length} images`);
  for (const line of pfLog) console.log(line);
  if (!pfLog.some((l) => l.includes('warning'))) console.log('pre-flight: all clear');
}

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, in all, or a path under game/ over 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, caps),
  );
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print every one, each path with the cap it is over, and exit 1. The
  // grader keeps a run's output from you, so a local run (above) is where you read this before you submit.
  console.error(refusalReport(out, 'game', caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals: this block is the same in every make.fun game and app kit's main.ts ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each, where buildDossier itself stops at the
 * first: a cap (`dossier cap:`) with the path over it and what was measured, a count or bytes, or another rule a file
 * breaks (`dossier:`). `root` is the directory the kit hands in, game or app. It reads only directory listings and
 * each screenshot's first 8 bytes.
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const cap = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined => (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const listing = (path: string, shown: string) => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  // The tree, walked as buildDossier walks it: every file, directory and link is an entry, and the files' sizes are summed.
  const treeDir = join(dir, root);
  const maxEntries = cap('max_files') ?? Infinity;
  const maxTreeBytes = cap('max_bytes') ?? Infinity;
  const maxPathBytes = cap('path_max_bytes') ?? GAME_PATH_MAX_BYTES;
  if (!isDirectory(treeDir)) found.push(`dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`);
  else {
    const files: { path: string; bytes: number }[] = [];
    const directories: string[] = [];
    const longPaths: string[] = [];
    // The entries in each directory at the tree's root, at any depth: where a count over the cap comes from.
    const under = new Map<string, number>();
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const e of listing(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? `${root}/` : `${root}/${rel}/`)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPathBytes) longPaths.push(`dossier cap: ${root}/${path} is a path of ${n(pathBytes)} bytes (max ${n(maxPathBytes)})`);
        entries++;
        const top = path.split('/')[0]!;
        const st = lstatSync(join(treeDir, path));
        if (st.isDirectory()) {
          directories.push(path);
          stack.push(path);
        } else if (st.isFile()) files.push({ path, bytes: st.size });
        else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
        if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
      }
    }
    found.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) found.push(`dossier cap: ... and ${n(longPaths.length - 5)} more paths under ${root}/ over ${n(maxPathBytes)} bytes`);
    if (entries > maxEntries) {
      const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `${root}/${top}/ (${n(count)})`);
      found.push(`dossier cap: ${root}/ has ${n(entries)} files and directories (max ${n(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
    }
    const total = files.reduce((sum, f) => sum + f.bytes, 0);
    if (total > maxTreeBytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `${root}/${f.path} (${n(f.bytes)} bytes)`);
      found.push(`dossier cap: ${root}/'s files come to ${n(total)} bytes (max ${n(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) found.push(`dossier: ${root}/index.html is a directory, not the page`);
    else if (index === undefined) found.push(`dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`);
    else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: ${root}/index.html is ${n(index.bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: its plain files whose names do not start with '.', in name order, as buildDossier reads them.
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  else {
    const shots = listing(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)}): ${shots.join(', ')}`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
      }
    }
  }
  return found;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal dossierRefusals finds, then buildDossier's own words. */
function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
