import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const rootDir = resolve(import.meta.dirname, '..');

function runTsc() {
  const tscJs = resolve(
    rootDir,
    'node_modules',
    'typescript',
    'bin',
    'tsc',
  );
  execFileSync(
    process.execPath,
    [tscJs, '-p', resolve(rootDir, 'tsconfig.json')],
    {
      cwd: rootDir,
      stdio: 'inherit',
    },
  );
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function assertCleanBundle(filePath, label, options = {}) {
  const content = readFileSync(filePath, 'utf8');
  const forbidden = [
    {
      name: 'unsafe DOM sink (in)',
      re: new RegExp(`\\b${['inner', 'HTML'].join('')}\\b`),
    },
    {
      name: 'unsafe DOM sink (out)',
      re: new RegExp(`\\b${['outer', 'HTML'].join('')}\\b`),
    },
    {
      name: 'unsafe DOM sink (insert)',
      re: new RegExp(`\\b${['insertAdjacent', 'HTML'].join('')}\\b`),
    },
    {
      name: 'document.write',
      re: new RegExp(`\\b${['document', '\\.write'].join('')}\\s*\\(`),
    },
    {
      name: 'dynamic eval',
      re: new RegExp(`\\b${['ev', 'al'].join('')}\\s*\\(`),
    },
    {
      name: 'dynamic Function constructor',
      re: new RegExp(`\\bnew\\s+${['Func', 'tion'].join('')}\\s*\\(`),
    },
  ];

  for (const check of forbidden) {
    if (check.re.test(content)) {
      throw new Error(
        `Build safety gate failed: ${label} contains forbidden construct (${check.name}).`,
      );
    }
  }

  if (options.isObsidianPlugin) {
    const nodeBuiltinsRe =
      /require\(\s*["'](?:node:|fs|path|crypto|child_process|os|http|https|net|tls|stream|zlib|worker_threads)["']/;
    if (nodeBuiltinsRe.test(content)) {
      throw new Error(
        `Build safety gate failed: ${label} imports Node-only built-ins (breaks isDesktopOnly: false).`,
      );
    }
    const rawFetchRe = /\bfetch\s*\(/;
    if (rawFetchRe.test(content)) {
      throw new Error(
        `Build safety gate failed: ${label} calls raw fetch() instead of Obsidian requestUrl.`,
      );
    }
  }
}

async function main() {
  // 1. Clean previous dist/
  rmSync(resolve(rootDir, 'dist'), { recursive: true, force: true });

  // 2. Compile strict TypeScript to dist/ (library, CLI, and tests)
  runTsc();

  // 3. Bundle Obsidian Community Plugin entrypoint -> main.js (CJS, browser platform for isDesktopOnly: false)
  const pluginOut = resolve(rootDir, 'main.js');
  await build({
    entryPoints: [resolve(rootDir, 'src/main.ts')],
    outfile: pluginOut,
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    treeShaking: true,
    sourcemap: false,
    logLevel: 'info',
    external: [
      'obsidian',
      'electron',
      '@codemirror/autocomplete',
      '@codemirror/collab',
      '@codemirror/commands',
      '@codemirror/language',
      '@codemirror/lint',
      '@codemirror/search',
      '@codemirror/state',
      '@codemirror/view',
      '@lezer/common',
      '@lezer/highlight',
      '@lezer/lr',
    ],
    banner: {
      js: '/* VaultShield Redactor — Obsidian Community Plugin (MIT Core) | Local-First, Zero Telemetry */',
    },
  });
  assertCleanBundle(pluginOut, 'main.js', { isObsidianPlugin: true });

  // 4. Bundle interactive client-side docs demo -> docs/app.js
  const demoEntry = resolve(rootDir, 'src/web/demo-app.ts');
  if (existsSync(demoEntry)) {
    const demoOut = resolve(rootDir, 'docs/app.js');
    await build({
      entryPoints: [demoEntry],
      outfile: demoOut,
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: 'es2022',
      treeShaking: true,
      sourcemap: false,
      logLevel: 'info',
      banner: {
        js: '/* VaultShield Interactive Browser Demo — 100% Client-Side, Zero Network Calls */',
      },
    });
    assertCleanBundle(demoOut, 'docs/app.js');
  }

  // 5. Verify Obsidian release manifest consistency
  const manifestPath = resolve(rootDir, 'manifest.json');
  const versionsPath = resolve(rootDir, 'versions.json');
  const stylesPath = resolve(rootDir, 'styles.css');
  const pkgPath = resolve(rootDir, 'package.json');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const versions = JSON.parse(readFileSync(versionsPath, 'utf8'));
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));

  if (manifest.version !== pkg.version) {
    throw new Error(
      `Version mismatch: manifest.json (${manifest.version}) !== package.json (${pkg.version})`,
    );
  }
  if (versions[manifest.version] !== manifest.minAppVersion) {
    throw new Error(
      `versions.json missing mapping "${manifest.version}": "${manifest.minAppVersion}"`,
    );
  }
  if (manifest.isDesktopOnly !== false) {
    throw new Error(
      `Expected manifest.json isDesktopOnly === false, received ${String(manifest.isDesktopOnly)}`,
    );
  }

  // 6. Stage exact Obsidian GitHub Release assets (tag = manifest.version, no "v" prefix) + SHA-256 manifest
  const releaseDir = resolve(rootDir, 'dist', `release-${manifest.version}`);
  mkdirSync(releaseDir, { recursive: true });

  const releaseAssets = [
    { name: 'main.js', src: pluginOut },
    { name: 'manifest.json', src: manifestPath },
    { name: 'styles.css', src: stylesPath },
  ];

  const checksumLines = [];
  for (const asset of releaseAssets) {
    const dest = resolve(releaseDir, asset.name);
    copyFileSync(asset.src, dest);
    const hash = sha256File(dest);
    checksumLines.push(`${hash}  ${asset.name}`);
  }
  writeFileSync(
    resolve(releaseDir, 'SHA256SUMS.txt'),
    checksumLines.join('\n') + '\n',
    'utf8',
  );

  console.log(
    `Build succeeded: main.js (${manifest.id} ${manifest.version}), dist/src/cli.js, docs/app.js, dist/release-${manifest.version}/`,
  );
  for (const line of checksumLines) {
    console.log(`  SHA-256 ${line}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
