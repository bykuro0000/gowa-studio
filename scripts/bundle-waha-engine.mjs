#!/usr/bin/env node
/**
 * Bundle native WAHA Core + GOWS (devlikeapro/gows-plus) + portable Node.js + FFmpeg (LGPL)
 * for zero-Docker GoWa Studio Desktop builds (Windows x64 & Linux x64/arm64).
 *
 * Usage:
 *   node scripts/bundle-waha-engine.mjs --platform linux --arch x64 --dry-run
 *   node scripts/bundle-waha-engine.mjs --platform win32 --arch x64 --node-only --dry-run
 *   node scripts/bundle-waha-engine.mjs --platform linux --arch x64 --out src-tauri/resources/waha-bundle
 *   node scripts/bundle-waha-engine.mjs --platform win32 --arch x64 --node-only --out src-tauri/resources/waha-bundle
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    platform: process.platform,
    arch: process.arch,
    outDir: path.resolve('src-tauri/resources/waha-bundle'),
    gowsTag: 'v1.0.50',
    wahaRepo: 'https://github.com/devlikeapro/waha.git',
    gowsRepo: 'https://github.com/devlikeapro/gows-plus.git',
    wahaRef: '2026.6.1',
    nodeVersion: 'v22.14.0',
    skipFfmpeg: false,
    nodeOnly: false,
    buildGowsFromSource: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--skip-ffmpeg') {
      opts.skipFfmpeg = true;
    } else if (arg === '--node-only') {
      opts.nodeOnly = true;
    } else if (arg === '--build-gows-from-source') {
      opts.buildGowsFromSource = true;
    } else if (arg === '--platform' && argv[i + 1]) {
      opts.platform = argv[++i];
    } else if (arg === '--arch' && argv[i + 1]) {
      opts.arch = argv[++i];
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (arg === '--gows-tag' && argv[i + 1]) {
      opts.gowsTag = argv[++i];
    } else if (arg === '--waha-ref' && argv[i + 1]) {
      opts.wahaRef = argv[++i];
    } else if (arg === '--node-version' && argv[i + 1]) {
      opts.nodeVersion = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log(`
GoWa Studio Desktop — Native WAHA + GOWS Engine Bundler

Options:
  --dry-run                  Show bundle plan, check prerequisites & patches without downloading
  --platform <p>             Target platform: win32 | linux (default: ${process.platform})
  --arch <a>                 Target arch: x64 | arm64 (default: ${process.arch})
  --out <dir>                Output bundle directory (default: src-tauri/resources/waha-bundle)
  --gows-tag <tag>           devlikeapro/gows-plus release tag (default: v1.0.50)
  --waha-ref <ref>           devlikeapro/waha git ref/tag (default: 2026.6.1)
  --node-version <ver>       Portable Node.js version (default: v22.14.0)
  --node-only                Bundle portable Node.js runtime + manifest.json only (for Windows cross/CI builds)
  --build-gows-from-source   Compile GOWS from source instead of downloading prebuilt Linux binary
  --skip-ffmpeg              Skip static FFmpeg download
`);
      process.exit(0);
    }
  }
  return opts;
}

function checkCmd(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.status === 0) {
    return (res.stdout || res.stderr || 'ok').split(/\r?\n/)[0].trim();
  }
  return null;
}

function run(cmd, args, cwd, extraEnv = {}) {
  console.log(`[bundle-waha] > ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function runAllowFailure(cmd, args, cwd, extraEnv = {}) {
  console.log(`[bundle-waha] > ${cmd} ${args.join(' ')}`);
  return spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function removeBrokenSymlinks(dir) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      if (!fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } else if (entry.isDirectory()) {
      removeBrokenSymlinks(fullPath);
    }
  }
}

export function copyDirFiltered(src, dest) {
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (source) => {
      const base = path.basename(source);
      if (base === '.git' || base === '.bin') {
        return false;
      }
      try {
        const stat = fs.lstatSync(source);
        if (stat.isSymbolicLink() && !fs.existsSync(source)) {
          return false;
        }
      } catch {
        return false;
      }
      return true;
    },
  });
  removeBrokenSymlinks(dest);
}

const psQuote = (p) => String(p).replace(/'/g, "''");

export function extractZip(archivePath, destDir, cwd) {
  ensureDir(destDir);
  if (process.platform === 'win32') {
    // Primary: Windows built-in bsdtar at explicit System32 path (avoids Git Bash GNU tar on PATH)
    const systemTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(systemTar)) {
      const res = runAllowFailure(systemTar, ['-xf', archivePath, '-C', destDir], cwd);
      if (res.status === 0 && fs.readdirSync(destDir).length > 0) {
        return;
      }
    }

    const expandCmd = `Expand-Archive -LiteralPath '${psQuote(archivePath)}' -DestinationPath '${psQuote(destDir)}' -Force`;

    // Fallback 1: PowerShell 7 (pwsh)
    const pwshRes = runAllowFailure('pwsh', ['-NoProfile', '-Command', expandCmd], cwd);
    if (pwshRes.status === 0 && fs.readdirSync(destDir).length > 0) {
      return;
    }

    // Fallback 2: Windows PowerShell 5.1 with PSModulePath stripped so it never loads PowerShell 7's Archive module
    const cleanEnv = { ...process.env };
    for (const key of Object.keys(cleanEnv)) {
      if (/^psmodulepath$/i.test(key)) {
        delete cleanEnv[key];
      }
    }
    console.log(`[bundle-waha] > powershell -NoProfile -Command ${expandCmd}`);
    execFileSync('powershell', ['-NoProfile', '-Command', expandCmd], {
      cwd,
      stdio: 'inherit',
      env: cleanEnv,
    });
    return;
  }

  const unzipRes = runAllowFailure('unzip', ['-q', archivePath, '-d', destDir], cwd);
  if (unzipRes.status !== 0) {
    run('tar', ['-xf', archivePath, '-C', destDir], cwd);
  }
}

async function downloadFile(url, destPath) {
  console.log(`[bundle-waha] Downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  console.log(`[bundle-waha] Saved ${destPath} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)`);
}

function resolveTargetIdentifiers(platform, arch) {
  const isWin = platform === 'win32' || platform === 'windows';
  const normPlatform = isWin ? 'win32' : 'linux';
  const goOs = isWin ? 'windows' : 'linux';
  const goArch = arch === 'arm64' ? 'arm64' : 'amd64';
  const nodeArch = arch === 'arm64' ? 'arm64' : 'x64';

  const nodeArchiveName = isWin
    ? `node-${nodeArch === 'x64' ? 'win-x64' : 'win-arm64'}`
    : `node-linux-${nodeArch}`;

  return {
    isWin,
    normPlatform,
    goOs,
    goArch,
    nodeArch,
    nodeArchiveName,
    gowsBinName: isWin ? 'gows.exe' : 'gows',
    nodeBinName: isWin ? 'node.exe' : 'node',
    ffmpegBinName: isWin ? 'ffmpeg.exe' : 'ffmpeg',
  };
}

function getPatchPaths() {
  return {
    gowsWindowsPatch: path.resolve('scripts/patches/gows-windows-tcp.patch'),
    wahaWindowsPatch: path.resolve('scripts/patches/waha-windows-tcp.patch'),
  };
}

function installWahaDependencies(wahaSrc) {
  const withAllowGit = runAllowFailure(
    'npm',
    ['install', '--legacy-peer-deps', '--allow-git=all'],
    wahaSrc
  );
  if (withAllowGit.status === 0) {
    return;
  }
  console.warn(
    '[bundle-waha] Retrying npm install without --allow-git=all (older npm compatibility)...'
  );
  run('npm', ['install', '--legacy-peer-deps'], wahaSrc);
}

function buildWahaCore(wahaSrc) {
  const buildRes = runAllowFailure('npm', ['run', 'build'], wahaSrc);
  const entryFile = path.join(wahaSrc, 'dist', 'main.js');
  if (buildRes.status !== 0) {
    if (fs.existsSync(entryFile)) {
      console.warn(
        `[bundle-waha] Warning: WAHA build exited with code ${buildRes.status}, but dist/main.js was emitted — continuing.`
      );
      return;
    }
    throw new Error(`WAHA build failed with status ${buildRes.status} and dist/main.js is missing.`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const target = resolveTargetIdentifiers(opts.platform, opts.arch);
  const patches = getPatchPaths();

  const nodeTag = opts.nodeVersion.startsWith('v') ? opts.nodeVersion : `v${opts.nodeVersion}`;
  const nodeFile = target.isWin
    ? `node-${nodeTag}-win-${target.nodeArch}.zip`
    : `node-${nodeTag}-linux-${target.nodeArch}.tar.xz`;
  const nodeUrl = `https://nodejs.org/dist/${nodeTag}/${nodeFile}`;

  const ffmpegUrl = target.isWin
    ? 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip'
    : target.nodeArch === 'arm64'
    ? 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linuxarm64-lgpl.tar.xz'
    : 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-lgpl.tar.xz';

  const gowsPrebuiltUrl = `https://github.com/devlikeapro/gows-plus/releases/download/${opts.gowsTag}/gows-${target.goArch}`;
  const usePrebuiltGows = !target.isWin && !opts.buildGowsFromSource;
  const gowsSource = opts.nodeOnly
    ? 'skipped-node-only'
    : usePrebuiltGows
    ? 'prebuilt-release'
    : 'source-build';

  const prereqs = {
    git: checkCmd('git'),
    go: checkCmd('go', ['version']),
    node: checkCmd('node'),
    npm: checkCmd('npm'),
    tar: checkCmd('tar'),
  };

  const plan = {
    targetPlatform: target.normPlatform,
    targetArch: target.nodeArch,
    goTarget: `${target.goOs}/${target.goArch}`,
    outputDir: opts.outDir,
    nodeOnly: opts.nodeOnly,
    gowsSource,
    components: {
      gows: opts.nodeOnly
        ? { skipped: true, reason: '--node-only specified' }
        : {
            repo: opts.gowsRepo,
            tag: opts.gowsTag,
            source: gowsSource,
            ...(usePrebuiltGows ? { prebuiltUrl: gowsPrebuiltUrl } : {}),
            output: path.join(opts.outDir, 'gows', target.gowsBinName),
            windowsTcpPatch: {
              path: patches.gowsWindowsPatch,
              exists: fs.existsSync(patches.gowsWindowsPatch),
              willApply: target.isWin && fs.existsSync(patches.gowsWindowsPatch),
            },
          },
      waha: opts.nodeOnly
        ? { skipped: true, reason: '--node-only specified' }
        : {
            repo: opts.wahaRepo,
            ref: opts.wahaRef || '2026.6.1',
            outputDir: path.join(opts.outDir, 'waha'),
            entryFile: path.join(opts.outDir, 'waha', 'dist', 'main.js'),
            windowsTcpPatch: {
              path: patches.wahaWindowsPatch,
              exists: fs.existsSync(patches.wahaWindowsPatch),
              willApply: target.isWin && fs.existsSync(patches.wahaWindowsPatch),
            },
          },
      node: {
        version: nodeTag,
        url: nodeUrl,
        output: path.join(opts.outDir, 'node', target.nodeBinName),
      },
      ffmpeg:
        opts.nodeOnly || opts.skipFfmpeg
          ? { skipped: true, reason: opts.nodeOnly ? '--node-only specified' : '--skip-ffmpeg specified' }
          : {
              url: ffmpegUrl,
              output: path.join(opts.outDir, 'ffmpeg', target.ffmpegBinName),
            },
    },
    prerequisites: prereqs,
  };

  if (opts.dryRun) {
    console.log('=== GoWa Studio Desktop — WAHA + GOWS Bundle Dry Run ===');
    console.log(JSON.stringify(plan, null, 2));
    if (!patches.gowsWindowsPatch || !fs.existsSync(patches.gowsWindowsPatch)) {
      console.error('[dry-run] Missing gows-windows-tcp.patch!');
      process.exit(1);
    }
    if (!patches.wahaWindowsPatch || !fs.existsSync(patches.wahaWindowsPatch)) {
      console.error('[dry-run] Missing waha-windows-tcp.patch!');
      process.exit(1);
    }
    console.log('[dry-run] Plan verified successfully.');
    return;
  }

  if (!opts.nodeOnly) {
    if (!prereqs.git || !prereqs.npm) {
      throw new Error(`Missing build tools: git=${Boolean(prereqs.git)}, npm=${Boolean(prereqs.npm)}`);
    }
    if (!usePrebuiltGows && !prereqs.go) {
      throw new Error('Missing Go toolchain required when compiling GOWS from source.');
    }
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gowa-studio-waha-bundle-'));
  console.log(`[bundle-waha] Working directory: ${workDir}`);

  try {
    ensureDir(opts.outDir);
    ensureDir(path.join(opts.outDir, 'node'));

    let gowsOut = null;

    if (!opts.nodeOnly) {
      ensureDir(path.join(opts.outDir, 'gows'));
      ensureDir(path.join(opts.outDir, 'waha'));
      ensureDir(path.join(opts.outDir, 'ffmpeg'));

      // 1. Download official prebuilt Linux GOWS binary, or compile from source when requested/Windows
      gowsOut = path.join(opts.outDir, 'gows', target.gowsBinName);
      if (usePrebuiltGows) {
        await downloadFile(gowsPrebuiltUrl, gowsOut);
        fs.chmodSync(gowsOut, 0o755);
      } else {
        const gowsSrc = path.join(workDir, 'gows-plus');
        run('git', ['clone', '--depth', '1', '--branch', opts.gowsTag, opts.gowsRepo, gowsSrc], workDir);
        if (target.isWin && fs.existsSync(patches.gowsWindowsPatch)) {
          const patchCheck = spawnSync('git', ['apply', '--check', patches.gowsWindowsPatch], {
            cwd: gowsSrc,
            stdio: 'pipe',
          });
          if (patchCheck.status === 0) {
            run('git', ['apply', patches.gowsWindowsPatch], gowsSrc);
          } else {
            console.warn(
              '[bundle-waha] Note: gows-windows-tcp.patch did not apply cleanly against upstream tag; continuing with upstream source.'
            );
          }
        }

        const goModuleDir = fs.existsSync(path.join(gowsSrc, 'src', 'go.mod'))
          ? path.join(gowsSrc, 'src')
          : gowsSrc;
        const goBuildTarget = fs.existsSync(path.join(goModuleDir, 'cmd', 'gows'))
          ? './cmd/gows'
          : '.';

        run('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', gowsOut, goBuildTarget], goModuleDir, {
          GOOS: target.goOs,
          GOARCH: target.goArch,
        });
        if (!target.isWin) fs.chmodSync(gowsOut, 0o755);
      }

      // 2. Clone, patch & build WAHA Core (Node)
      const wahaSrc = path.join(workDir, 'waha');
      const cloneArgs = ['clone', '--depth', '1'];
      if (opts.wahaRef) {
        cloneArgs.push('--branch', opts.wahaRef);
      }
      cloneArgs.push(opts.wahaRepo, wahaSrc);
      run('git', cloneArgs, workDir);

      if (target.isWin && fs.existsSync(patches.wahaWindowsPatch)) {
        const wahaPatchCheck = spawnSync('git', ['apply', '--check', patches.wahaWindowsPatch], {
          cwd: wahaSrc,
          stdio: 'pipe',
        });
        if (wahaPatchCheck.status === 0) {
          run('git', ['apply', patches.wahaWindowsPatch], wahaSrc);
        } else {
          console.warn(
            '[bundle-waha] Note: waha-windows-tcp.patch did not apply cleanly against current WAHA ref; check upstream net/http2 adapter.'
          );
        }
      }

      installWahaDependencies(wahaSrc);
      buildWahaCore(wahaSrc);
      run('npm', ['prune', '--omit=dev', '--legacy-peer-deps'], wahaSrc);

      const wahaDest = path.join(opts.outDir, 'waha');
      fs.rmSync(wahaDest, { recursive: true, force: true });
      ensureDir(wahaDest);
      copyDirFiltered(path.join(wahaSrc, 'dist'), path.join(wahaDest, 'dist'));
      copyDirFiltered(path.join(wahaSrc, 'node_modules'), path.join(wahaDest, 'node_modules'));
      fs.copyFileSync(path.join(wahaSrc, 'package.json'), path.join(wahaDest, 'package.json'));
    }

    // 3. Download portable Node.js binary
    const nodeArchivePath = path.join(workDir, nodeFile);
    await downloadFile(nodeUrl, nodeArchivePath);
    const nodeExtractDir = path.join(workDir, 'node-extract');
    ensureDir(nodeExtractDir);
    if (target.isWin) {
      extractZip(nodeArchivePath, nodeExtractDir, workDir);
    } else {
      run('tar', ['-xf', nodeArchivePath, '-C', nodeExtractDir], workDir);
    }

    const innerNodeDir = fs
      .readdirSync(nodeExtractDir)
      .map((entry) => path.join(nodeExtractDir, entry))
      .find((full) => fs.statSync(full).isDirectory());
    if (!innerNodeDir) {
      throw new Error('Failed to find extracted Node.js folder');
    }
    const extractedNodeBin = target.isWin
      ? path.join(innerNodeDir, 'node.exe')
      : path.join(innerNodeDir, 'bin', 'node');
    const outNodeBin = path.join(opts.outDir, 'node', target.nodeBinName);
    fs.copyFileSync(extractedNodeBin, outNodeBin);
    if (!target.isWin) fs.chmodSync(outNodeBin, 0o755);

    // 4. Download static FFmpeg binary (LGPL — voice notes & video conversion in GOWS)
    if (!opts.nodeOnly && !opts.skipFfmpeg) {
      const ffmpegArchive = path.join(workDir, path.basename(ffmpegUrl));
      await downloadFile(ffmpegUrl, ffmpegArchive);
      const ffmpegExtract = path.join(workDir, 'ffmpeg-extract');
      ensureDir(ffmpegExtract);
      if (target.isWin) {
        extractZip(ffmpegArchive, ffmpegExtract, workDir);
      } else {
        run('tar', ['-xf', ffmpegArchive, '-C', ffmpegExtract], workDir);
      }
      const ffmpegDir = fs
        .readdirSync(ffmpegExtract)
        .map((entry) => path.join(ffmpegExtract, entry))
        .find((full) => fs.statSync(full).isDirectory());
      if (ffmpegDir) {
        const ffmpegBin = path.join(ffmpegDir, 'bin', target.ffmpegBinName);
        if (fs.existsSync(ffmpegBin)) {
          const outFfmpeg = path.join(opts.outDir, 'ffmpeg', target.ffmpegBinName);
          fs.copyFileSync(ffmpegBin, outFfmpeg);
          if (!target.isWin) fs.chmodSync(outFfmpeg, 0o755);
        }
      }
    }

    // 5. Write bundle manifest.json
    const manifest = {
      name: 'gowa-studio-waha-gows-bundle',
      engine: opts.nodeOnly ? 'NODE_ONLY' : 'GOWS',
      nodeOnly: opts.nodeOnly,
      gowsSource,
      gowsTag: opts.nodeOnly ? null : opts.gowsTag,
      wahaRef: opts.nodeOnly ? null : opts.wahaRef || '2026.6.1',
      nodeVersion: nodeTag,
      platform: target.normPlatform,
      arch: target.nodeArch,
      builtAt: new Date().toISOString(),
      binaries: {
        gows: gowsOut ? path.relative(opts.outDir, gowsOut) : null,
        wahaEntry: opts.nodeOnly ? null : 'waha/dist/main.js',
        node: path.relative(opts.outDir, outNodeBin),
        ffmpeg: opts.nodeOnly || opts.skipFfmpeg ? null : `ffmpeg/${target.ffmpegBinName}`,
      },
    };
    fs.writeFileSync(path.join(opts.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(`[bundle-waha] Bundle ready at ${opts.outDir}`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

const __filename = fileURLToPath(import.meta.url);
const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = path.resolve(__filename);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
})();

if (isDirectRun) {
  main().catch((err) => {
    console.error('[bundle-waha] ERROR:', err);
    process.exit(1);
  });
}
