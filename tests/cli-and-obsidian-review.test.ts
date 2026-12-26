import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { runCli } from '../src/cli.js';

const projectRoot = resolve(import.meta.dirname, '..', '..');

const EXPECTED_STRICT_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none';";

const POLAR_VAULTSHIELD_SOLO =
  'https://buy.polar.sh/polar_cl_R03T6zzlREf8CQoz9aMsKToWfpHrIcNnqFak44UNwpH';
const POLAR_VAULTSHIELD_TEAM =
  'https://buy.polar.sh/polar_cl_soDAz1LrPLMdegwSv8tk5uU4MRdhrdRj1s2LY0YdeAe';
const ALLOWED_POLAR_CHECKOUT_URLS = new Set<string>([
  POLAR_VAULTSHIELD_SOLO,
  POLAR_VAULTSHIELD_TEAM,
]);

function walkFiles(
  dir: string,
  ignoreDirs: Set<string>,
  out: string[] = [],
): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (ignoreDirs.has(entry.name)) {
        continue;
      }
      walkFiles(join(dir, entry.name), ignoreDirs, out);
    } else if (entry.isFile()) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function sha256Of(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

describe('Companion CLI — Pre-Commit Exit Codes (0/2/1) & SARIF/JSON/MD Outputs', () => {
  it('returns exit code 0 on clean vault and exit code 2 when secrets exist', () => {
    const tempVault = mkdtempSync(join(tmpdir(), 'vaultshield-cli-'));
    try {
      mkdirSync(join(tempVault, 'templates'), { recursive: true });
      mkdirSync(join(tempVault, '.obsidian'), { recursive: true });

      // Clean note
      writeFileSync(
        join(tempVault, 'daily.md'),
        '# Daily Note\nDate: 2026-12-26\nUUID: 550e8400-e29b-41d4-a716-446655440000\n',
        'utf8',
      );
      // .obsidian folder must be ignored automatically
      writeFileSync(
        join(tempVault, '.obsidian', 'ignored.md'),
        `Secret: ${['AKIA', 'IOSFODNN7', 'IGN991A'].join('')}\n`,
        'utf8',
      );

      let outClean = '';
      let errClean = '';
      const cleanCode = runCli(['scan', tempVault, '--format', 'json'], {
        stdout: (c) => (outClean += c),
        stderr: (c) => (errClean += c),
      });
      assert.equal(cleanCode, 0);
      assert.equal(errClean, '');
      assert.equal(JSON.parse(outClean).summary.totalFindings, 0);

      // Add a leaked secret note + allowlisted template note
      const leakedKey = ['sk', 'proj', 'CliLeak99887766554433221100AaBbCc'].join('-');
      writeFileSync(
        join(tempVault, 'secrets.md'),
        `# Ops\nOPENAI_API_KEY=${leakedKey}\n`,
        'utf8',
      );
      writeFileSync(
        join(tempVault, 'templates', 'sample.md'),
        `# Template\nOPENAI_API_KEY=${leakedKey}\n`,
        'utf8',
      );
      writeFileSync(
        join(tempVault, '.vaultshieldignore'),
        'templates/**\n',
        'utf8',
      );

      let sarifOut = '';
      const leakCode = runCli(['scan', tempVault, '--format', 'sarif'], {
        stdout: (c) => (sarifOut += c),
        stderr: () => {},
      });
      assert.equal(leakCode, 2);
      const sarif = JSON.parse(sarifOut);
      assert.equal(sarif.version, '2.1.0');
      assert.equal(sarif.runs[0].results.length, 1);
      assert.equal(
        sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri,
        'secrets.md',
      );
      assert.equal(sarifOut.includes(leakedKey), false);

      // Markdown output to file
      const reportFile = join(tempVault, 'audit-report.md');
      const mdCode = runCli(
        ['scan', tempVault, '--format', 'md', '--output', reportFile],
        { stdout: () => {}, stderr: () => {} },
      );
      assert.equal(mdCode, 2);
      const mdText = readFileSync(reportFile, 'utf8');
      assert.ok(mdText.includes('# VaultShield Pre-Sync / Pre-Publish Audit Report'));
      assert.equal(mdText.includes(leakedKey), false);

      // Invalid path -> exit code 1
      const badCode = runCli(['scan', join(tempVault, 'does-not-exist')], {
        stdout: () => {},
        stderr: () => {},
      });
      assert.equal(badCode, 1);

      // Verify real OS child-process exit codes (0 and 2) via node dist/src/cli.js
      const cliBin = join(projectRoot, 'dist', 'src', 'cli.js');
      const procLeak = spawnSync(
        process.execPath,
        [cliBin, 'scan', tempVault, '--format', 'json'],
        { encoding: 'utf8' },
      );
      assert.equal(procLeak.status, 2);
      assert.equal(JSON.parse(procLeak.stdout).summary.totalFindings, 1);

      const procClean = spawnSync(
        process.execPath,
        [cliBin, 'scan', join(tempVault, 'daily.md'), '--format', 'json'],
        { encoding: 'utf8' },
      );
      assert.equal(procClean.status, 0);
      assert.equal(JSON.parse(procClean.stdout).summary.totalFindings, 0);
    } finally {
      rmSync(tempVault, { recursive: true, force: true });
    }
  });
});

describe('Obsidian Plugin Review Bot, OpenSSF Governance & Release Pack Audit', () => {
  it('validates manifest.json, versions.json, styles.css, main.js, and staged dist/release-1.0.0/', () => {
    const manifest = JSON.parse(
      readFileSync(join(projectRoot, 'manifest.json'), 'utf8'),
    );
    const versions = JSON.parse(
      readFileSync(join(projectRoot, 'versions.json'), 'utf8'),
    );
    const styles = readFileSync(join(projectRoot, 'styles.css'), 'utf8');
    const mainJs = readFileSync(join(projectRoot, 'main.js'), 'utf8');

    assert.equal(manifest.id, 'vaultshield-redactor');
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.minAppVersion, '1.5.0');
    assert.equal(manifest.isDesktopOnly, false);
    assert.equal(manifest.author, 'Nguyen Thanh Nhan (VeriStack Studio)');
    assert.equal(manifest.authorUrl, 'https://ngrey9.github.io/veristack-studio/');
    assert.equal(
      manifest.fundingUrl,
      'https://ngrey9.github.io/veristack-studio/#contact',
    );
    assert.ok(manifest.description.endsWith('.'));
    assert.equal(versions['1.0.0'], '1.5.0');
    assert.ok(styles.includes('.vaultshield-modal'));
    assert.ok(mainJs.length > 5000);

    // Zero Node-only module imports and zero raw fetch() in main.js (mobile-safe isDesktopOnly: false)
    assert.equal(/require\(\s*["']node:/.test(mainJs), false);
    assert.equal(
      /require\(\s*["'](?:fs|path|crypto|child_process|os|http|https|net|tls)["']\s*\)/.test(
        mainJs,
      ),
      false,
    );
    assert.equal(/\bfetch\s*\(/.test(mainJs), false);

    // Verify dist/release-1.0.0/ staged release assets + SHA256SUMS.txt parity
    const releaseDir = join(projectRoot, 'dist', 'release-1.0.0');
    const sumsPath = join(releaseDir, 'SHA256SUMS.txt');
    assert.ok(existsSync(sumsPath), 'Missing dist/release-1.0.0/SHA256SUMS.txt');
    const sumsLines = readFileSync(sumsPath, 'utf8')
      .trim()
      .split(/\r?\n/);
    assert.equal(sumsLines.length, 3);

    for (const asset of ['main.js', 'manifest.json', 'styles.css']) {
      const rootAsset = join(projectRoot, asset);
      const stagedAsset = join(releaseDir, asset);
      assert.ok(existsSync(stagedAsset), `Missing staged release asset ${asset}`);
      const rootHash = sha256Of(rootAsset);
      const stagedHash = sha256Of(stagedAsset);
      assert.equal(stagedHash, rootHash, `Hash mismatch for ${asset}`);
      assert.ok(
        sumsLines.includes(`${stagedHash}  ${asset}`),
        `SHA256SUMS.txt missing exact digest for ${asset}`,
      );
    }
  });

  it('verifies OpenSSF governance files, CI matrix, and GitHub Pages subpath hygiene', () => {
    const requiredFiles = [
      'LICENSE',
      'README.md',
      'SECURITY.md',
      'CONTRIBUTING.md',
      'CHANGELOG.md',
      'OBSIDIAN_SUBMISSION_CHECKLIST.md',
      '.gitignore',
      '.github/workflows/ci.yml',
      'manifest.json',
      'versions.json',
      'styles.css',
      'main.js',
      'docs/.nojekyll',
      'docs/favicon.svg',
      'docs/styles.css',
      'docs/app.js',
      'docs/index.html',
      'docs/privacy.html',
      'docs/terms.html',
    ];
    for (const rel of requiredFiles) {
      assert.ok(existsSync(join(projectRoot, rel)), `Missing required file: ${rel}`);
    }

    assert.equal(statSync(join(projectRoot, 'docs', '.nojekyll')).size, 0);

    const license = readFileSync(join(projectRoot, 'LICENSE'), 'utf8');
    assert.ok(license.includes('MIT License'));
    assert.ok(license.includes('2026 Nguyen Thanh Nhan (VeriStack Studio)'));

    const ci = readFileSync(join(projectRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.ok(ci.includes('ubuntu-latest'));
    assert.ok(ci.includes('windows-latest'));
    assert.ok(ci.includes('node-version: "24"'));

    const gitignore = readFileSync(join(projectRoot, '.gitignore'), 'utf8');
    assert.ok(gitignore.includes('node_modules/'));
    assert.ok(gitignore.includes('dist/'));
    assert.ok(gitignore.includes('.test-dist/'));

    const docsDir = join(projectRoot, 'docs');
    for (const htmlFile of ['index.html', 'privacy.html', 'terms.html']) {
      const html = readFileSync(join(docsDir, htmlFile), 'utf8');
      assert.match(html, /^<!doctype html>/i, `docs/${htmlFile}: missing doctype`);
      assert.match(html, /<html\s+lang="en"/i, `docs/${htmlFile}: missing lang=en`);
      assert.ok(
        html.includes(`content="${EXPECTED_STRICT_CSP}"`),
        `docs/${htmlFile}: missing exact Strict CSP (connect-src 'none')`,
      );
      assert.equal(/\son[a-z]+\s*=/i.test(html), false, `docs/${htmlFile}: inline handler forbidden`);
      assert.equal(/\sstyle\s*=/i.test(html), false, `docs/${htmlFile}: inline style forbidden`);
      assert.equal(
        /fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i.test(html),
        false,
        `docs/${htmlFile}: external CDN forbidden`,
      );
      // Verify every target="_blank" link sets rel="noopener noreferrer"
      const blankAnchorRe = /<a\b[^>]*\btarget="_blank"[^>]*>/gi;
      let aMatch: RegExpExecArray | null;
      while ((aMatch = blankAnchorRe.exec(html)) !== null) {
        assert.match(
          aMatch[0],
          /\brel="noopener noreferrer"/i,
          `docs/${htmlFile}: target="_blank" missing rel="noopener noreferrer" in ${aMatch[0]}`,
        );
      }
      // Verify all href/src links are subpath-safe (no leading '/' root-absolute refs)
      const refRe = /\b(?:href|src)="([^"]+)"/g;
      let m: RegExpExecArray | null;
      while ((m = refRe.exec(html)) !== null) {
        const val = m[1]!;
        assert.equal(val.startsWith('/'), false, `docs/${htmlFile}: root-absolute ref breaks subpath (${val})`);
        if (val.startsWith('./')) {
          const [relTarget] = val.split('#');
          assert.ok(
            existsSync(join(docsDir, relTarget!.slice(2))),
            `docs/${htmlFile}: broken local asset/page ref ${val}`,
          );
        }
      }
    }

    // Verify exact 2/2 live Polar.sh USD checkout links in docs/index.html and README.md
    const indexHtml = readFileSync(join(docsDir, 'index.html'), 'utf8');
    const readmeMd = readFileSync(join(projectRoot, 'README.md'), 'utf8');
    const indexPolarUrls = new Set(
      indexHtml.match(/https:\/\/buy\.polar\.sh\/[A-Za-z0-9_-]+/g) ?? [],
    );
    assert.deepEqual(
      indexPolarUrls,
      ALLOWED_POLAR_CHECKOUT_URLS,
      'docs/index.html must contain exact 2/2 authorized VaultShield Polar.sh checkout links',
    );
    const readmePolarUrls = new Set(
      readmeMd.match(/https:\/\/buy\.polar\.sh\/[A-Za-z0-9_-]+/g) ?? [],
    );
    assert.deepEqual(
      readmePolarUrls,
      ALLOWED_POLAR_CHECKOUT_URLS,
      'README.md must contain exact 2/2 authorized VaultShield Polar.sh checkout links',
    );
  });

  it('enforces zero unsafe HTML sinks, zero dynamic eval, zero workspace/placeholder/secret leaks across repo', () => {
    const files = walkFiles(
      projectRoot,
      new Set(['node_modules', 'dist', '.test-dist', '.git']),
    );
    const forbiddenDom = [
      new RegExp(`\\b${['inner', 'HTML'].join('')}\\b`),
      new RegExp(`\\b${['outer', 'HTML'].join('')}\\b`),
      new RegExp(`\\b${['insertAdjacent', 'HTML'].join('')}\\b`),
      new RegExp(`\\b${['document', '\\.write'].join('')}\\s*\\(`),
      new RegExp(`\\b${['ev', 'al'].join('')}\\s*\\(`),
      new RegExp(`\\bnew\\s+${['Func', 'tion'].join('')}\\s*\\(`),
    ];
    const forbiddenStrings = [
      new RegExp(['Make', 'Moneyv2'].join(''), 'i'),
      new RegExp(['C:\\\\', 'Users'].join(''), 'i'),
      new RegExp(['d:\\\\', 'projects'].join(''), 'i'),
      new RegExp(['tra', 'cks/'].join(''), 'i'),
      new RegExp(`\\b${['YO', 'UR_'].join('')}[A-Z0-9_]+`),
      new RegExp(`\\b(?:${['TO', 'DO'].join('')}|${['TB', 'D'].join('')})\\b`),
      // Secret token literals (GH013 guard)
      new RegExp(`\\b${['sk', 'proj'].join('-')}-[A-Za-z0-9_-]{20,}\\b`),
      new RegExp(`\\b${['sk', 'ant', 'api'].join('-')}\\d{2}-[A-Za-z0-9_-]{20,}\\b`),
      new RegExp(`\\b${['AK', 'IA'].join('')}[0-9A-Z]{16}\\b`),
      new RegExp(`\\b${['gh', 'p_'].join('')}[A-Za-z0-9]{30,}\\b`),
      new RegExp(`\\b${['sk_', 'live_'].join('')}[A-Za-z0-9]{20,}\\b`),
    ];

    for (const file of files) {
      if (file.endsWith('package-lock.json')) {
        continue;
      }
      const content = readFileSync(file, 'utf8');
      for (const re of forbiddenDom) {
        assert.equal(
          re.test(content),
          false,
          `Forbidden DOM/eval pattern ${re} found in ${file}`,
        );
      }
      for (const re of forbiddenStrings) {
        assert.equal(
          re.test(content),
          false,
          `Forbidden leak/placeholder pattern ${re} found in ${file}`,
        );
      }
      // Enforce strict allowlist on any Polar.sh checkout links across the repo
      const polarRe = new RegExp(
        `https?://(?:${['bu', 'y'].join('')}|${['check', 'out'].join('')})\\.polar\\.sh/[^\\s"'<>\`)]+`,
        'gi',
      );
      for (const match of content.matchAll(polarRe)) {
        const url = match[0];
        assert.ok(
          ALLOWED_POLAR_CHECKOUT_URLS.has(url),
          `Unauthorized Polar.sh checkout URL ${url} found in ${file}`,
        );
        const relPath = file.slice(projectRoot.length + 1).replace(/\\/g, '/');
        assert.ok(
          relPath === 'docs/index.html' ||
            relPath === 'README.md' ||
            relPath.startsWith('tests/'),
          `Polar.sh checkout URL must not appear in ${relPath}`,
        );
      }
    }
  });

  it('loads bundled main.js against mocked obsidian API and executes commands cleanly', async () => {
    const mainJsCode = readFileSync(join(projectRoot, 'main.js'), 'utf8');
    const commands: Array<{
      id: string;
      name: string;
      callback?: () => void;
      editorCallback?: (editor: unknown, view: unknown) => void;
    }> = [];
    const ribbonIcons: string[] = [];
    const notices: string[] = [];
    let copiedToClipboard = '';
    let registeredTab: { display: () => void } | null = null;

    class MockEl {
      children: MockEl[] = [];
      textContent = '';
      classes = new Set<string>();
      empty() {
        this.children = [];
      }
      addClass(...cls: string[]) {
        for (const c of cls) this.classes.add(c);
      }
      setText(t: string) {
        this.textContent = t;
      }
      setAttribute() {}
      addEventListener() {}
      createEl(_tag: string, opts?: { text?: string }) {
        const child = new MockEl();
        if (opts?.text) child.textContent = opts.text;
        this.children.push(child);
        return child;
      }
      createDiv(opts?: { text?: string }) {
        return this.createEl('div', opts);
      }
      createSpan(opts?: { text?: string }) {
        return this.createEl('span', opts);
      }
    }

    class MockSetting {
      setName() { return this; }
      setDesc() { return this; }
      setHeading() { return this; }
      addToggle(cb: (t: unknown) => void) {
        cb({ setValue: () => ({ onChange: () => {} }) });
        return this;
      }
      addText(cb: (t: unknown) => void) {
        cb({
          inputEl: {},
          setPlaceholder() { return this; },
          setValue() { return this; },
          onChange() { return this; },
        });
        return this;
      }
      addTextArea(cb: (t: unknown) => void) {
        cb({
          inputEl: {},
          setPlaceholder() { return this; },
          setValue() { return this; },
          onChange() { return this; },
        });
        return this;
      }
      addButton(cb: (b: unknown) => void) {
        cb({
          setButtonText() { return this; },
          setCta() { return this; },
          setWarning() { return this; },
          onClick() { return this; },
        });
        return this;
      }
      addDropdown(cb: (d: unknown) => void) {
        cb({
          addOption() { return this; },
          setValue() { return this; },
          onChange() { return this; },
        });
        return this;
      }
    }

    const obsidianMock = {
      Plugin: class {
        app: unknown;
        manifest: unknown;
        constructor(app: unknown, manifest: unknown) {
          this.app = app;
          this.manifest = manifest;
        }
        async loadData() { return {}; }
        async saveData() {}
        addCommand(cmd: {
          id: string;
          name: string;
          callback?: () => void;
          editorCallback?: (editor: unknown, view: unknown) => void;
        }) {
          commands.push(cmd);
          return cmd;
        }
        addRibbonIcon(icon: string) {
          ribbonIcons.push(icon);
          return new MockEl();
        }
        addStatusBarItem() { return new MockEl(); }
        addSettingTab(tab: { display: () => void }) {
          registeredTab = tab;
        }
        registerEvent() {}
      },
      PluginSettingTab: class {
        app: unknown;
        containerEl = new MockEl();
        constructor(app: unknown) {
          this.app = app;
        }
      },
      Setting: MockSetting,
      Modal: class {
        contentEl = new MockEl();
        onOpen() {}
        open() {
          this.onOpen();
        }
        close() {}
      },
      Notice: class {
        constructor(msg: string) {
          notices.push(String(msg));
        }
      },
      MarkdownView: class {},
      TFile: class {},
      Platform: { isDesktop: true, isMobile: false },
      requestUrl: async () => ({ status: 401, json: {} }),
    };

    const mod: { exports: { default?: new (a: unknown, m: unknown) => unknown } } = {
      exports: {},
    };
    const sandbox = {
      module: mod,
      exports: mod.exports,
      require: (id: string) => {
        if (id === 'obsidian') return obsidianMock;
        throw new Error(`Unexpected require inside mobile-safe main.js: ${id}`);
      },
      navigator: {
        clipboard: {
          writeText: async (text: string) => {
            copiedToClipboard = text;
          },
        },
      },
      TextEncoder,
      TextDecoder,
      URL,
      setTimeout,
      clearTimeout,
      AbortController,
    };

    vm.runInNewContext(mainJsCode, sandbox);
    const PluginCtor = mod.exports.default as new (
      a: unknown,
      m: unknown,
    ) => { onload: () => Promise<void>; onunload: () => void };
    assert.equal(typeof PluginCtor, 'function');

    const secretKey = ['sk', 'proj', 'PluginSmoke99887766554433221100'].join('-');
    let editorText = `# Note\nOPENAI_API_KEY=${secretKey}\n`;
    const mockEditor = {
      getValue: () => editorText,
      setValue: (val: string) => {
        editorText = val;
      },
      getSelection: () => '',
    };
    const mockView = { editor: mockEditor, file: { path: 'ops/note.md' } };
    const mockApp = {
      workspace: {
        on: () => ({}),
        getActiveViewOfType: () => mockView,
      },
      vault: {
        getMarkdownFiles: () => [{ path: 'ops/note.md' }],
        cachedRead: async () => editorText,
      },
    };

    const instance = new PluginCtor(mockApp, { version: '1.0.0' });
    await instance.onload();

    assert.equal(commands.length, 6);
    assert.equal(ribbonIcons.length, 1);
    for (const cmd of commands) {
      assert.equal(
        cmd.name.toLowerCase().includes('vaultshield'),
        false,
        `Command "${cmd.name}" should not repeat plugin name`,
      );
    }

    // Exercise Mode 1 (non-destructive copy for AI)
    const copyCmd = commands.find((c) => c.id === 'copy-redacted-note-for-ai');
    assert.ok(copyCmd?.editorCallback);
    copyCmd.editorCallback(mockEditor, mockView);
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(copiedToClipboard.includes('[REDACTED:OPENAI_KEY]'));
    assert.equal(copiedToClipboard.includes(secretKey), false);
    assert.ok(editorText.includes(secretKey), 'Copy for AI must not mutate original note');

    // Exercise Pro Pseudonymize fail-closed when unlicensed
    const pseudoCmd = commands.find((c) => c.id === 'pseudonymize-active-note-pro');
    assert.ok(pseudoCmd?.editorCallback);
    pseudoCmd.editorCallback(mockEditor, mockView);
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(notices.some((n) => n.includes('VaultShield Pro required')));

    // Exercise Scan Active Note modal rendering cleanly via safe Obsidian DOM helpers
    const scanCmd = commands.find((c) => c.id === 'scan-active-note');
    assert.ok(scanCmd?.callback);
    scanCmd.callback();

    assert.ok(registeredTab);
    (registeredTab as { display: () => void }).display();
    instance.onunload();
  });
});
