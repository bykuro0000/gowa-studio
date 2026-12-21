import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

function copyDirSync(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function prefixExtensionPaths(manifest, prefix) {
  const cloned = JSON.parse(JSON.stringify(manifest));
  const addPrefix = (p) => (typeof p === 'string' && !p.startsWith(prefix) ? `${prefix}${p}` : p);

  if (cloned.action?.default_icon) {
    for (const key of Object.keys(cloned.action.default_icon)) {
      cloned.action.default_icon[key] = addPrefix(cloned.action.default_icon[key]);
    }
  }
  if (cloned.side_panel?.default_path) {
    cloned.side_panel.default_path = addPrefix(cloned.side_panel.default_path);
  }
  if (cloned.background?.service_worker) {
    cloned.background.service_worker = addPrefix(cloned.background.service_worker);
  }
  if (Array.isArray(cloned.content_scripts)) {
    cloned.content_scripts = cloned.content_scripts.map((cs) => ({
      ...cs,
      js: Array.isArray(cs.js) ? cs.js.map(addPrefix) : cs.js,
      css: Array.isArray(cs.css) ? cs.css.map(addPrefix) : cs.css,
    }));
  }
  if (cloned.icons) {
    for (const key of Object.keys(cloned.icons)) {
      cloned.icons[key] = addPrefix(cloned.icons[key]);
    }
  }
  return cloned;
}

function stripNonExtensionArtifacts(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      stripNonExtensionArtifacts(fullPath);
      try {
        if (fs.readdirSync(fullPath).length === 0) {
          fs.rmdirSync(fullPath);
        }
      } catch {}
    } else if (
      entry.name === 'server.cjs' ||
      entry.name.endsWith('.map') ||
      entry.name.endsWith('.zip') ||
      entry.name === '.gitignore'
    ) {
      fs.unlinkSync(fullPath);
    }
  }
}

async function packageExtension() {
  const distDir = path.resolve('dist');
  if (!fs.existsSync(distDir)) {
    console.error('Dist directory does not exist! Run npm run build first.');
    return;
  }

  // 1. Copy dist contents to /chrome-extension
  const extensionDir = path.resolve('chrome-extension');
  if (fs.existsSync(extensionDir)) {
    fs.rmSync(extensionDir, { recursive: true, force: true });
  }
  copyDirSync(distDir, extensionDir);

  // Strip backend server bundle, sourcemaps, gitignore, and any zips from client extension folder
  stripNonExtensionArtifacts(extensionDir);

  // 2. Use public/manifest.json as single source of truth
  const baseManifestPath = path.resolve('public/manifest.json');
  const baseManifest = JSON.parse(fs.readFileSync(baseManifestPath, 'utf-8'));

  fs.writeFileSync(
    path.join(extensionDir, 'manifest.json'),
    JSON.stringify(baseManifest, null, 2) + '\n'
  );

  // 3. Derive root manifest.json so loading repo root in chrome://extensions also works
  const rootManifest = prefixExtensionPaths(baseManifest, 'chrome-extension/');
  fs.writeFileSync(
    path.resolve('manifest.json'),
    JSON.stringify(rootManifest, null, 2) + '\n'
  );

  // 4. Create ZIP package for 1-click in-app download
  const zip = new JSZip();

  function addFolderToZip(folderPath, zipFolder) {
    const items = fs.readdirSync(folderPath);
    for (const item of items) {
      if (item.endsWith('.zip')) continue;
      const fullPath = path.join(folderPath, item);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        const subZip = zipFolder.folder(item);
        addFolderToZip(fullPath, subZip);
      } else {
        const fileData = fs.readFileSync(fullPath);
        zipFolder.file(item, fileData);
      }
    }
  }

  addFolderToZip(extensionDir, zip);

  const readmeContent = `=== PANDUAN MEMASANG EKSTENSI GOWA STUDIO DI GOOGLE CHROME ===

1. EKSTRAK FILE INI
   Folder ini berisi manifest.json, index.html, icons/, dan assets/.

2. BUKA GOOGLE CHROME
   Buka URL: chrome://extensions

3. AKTIFKAN "DEVELOPER MODE" (Mode Pengembang)
   Nyalakan sakelar di pojok kanan atas.

4. KLIK "LOAD UNPACKED" (Muat yang belum dibongkar)
   Pilih folder hasil ekstrak file zip ini (folder tempat manifest.json berada).

5. PAIRING 1-KLIK DENGAN DESKTOP APP
   Buka tab WAHA -> Desktop & GOWS Hub -> klik Minta Pairing 1-Klik untuk
   terhubung otomatis ke GoWa Studio Desktop (http://127.0.0.1:3030).

6. SELESAI!
   Ekstensi langsung siap dipakai di Chrome Side Panel.
`;
  zip.file('CARA_PASANG.txt', readmeContent);
  fs.writeFileSync(path.join(extensionDir, 'CARA_PASANG.txt'), readmeContent);

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  const publicZipPath = path.resolve('public/gowa-studio-extension.zip');
  fs.writeFileSync(publicZipPath, zipBuffer);
  console.log(`Saved extension zip to public: ${publicZipPath} (${zipBuffer.length} bytes)`);

  const distZipPath = path.resolve('dist/gowa-studio-extension.zip');
  fs.writeFileSync(distZipPath, zipBuffer);
  console.log(`Saved extension zip to dist: ${distZipPath} (${zipBuffer.length} bytes)`);

  const tauriExtDir = path.resolve('src-tauri/resources/extension');
  fs.mkdirSync(tauriExtDir, { recursive: true });
  const tauriZipPath = path.join(tauriExtDir, 'gowa-studio-chrome-extension.zip');
  fs.writeFileSync(tauriZipPath, zipBuffer);
  console.log(`Saved extension zip to Tauri resources: ${tauriZipPath} (${zipBuffer.length} bytes)`);
}

packageExtension().catch(console.error);
