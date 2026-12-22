import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'packages/vscode');
const version = process.argv[2] ?? '0.1.0';
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw new Error('Expected a stable version MAJOR.MINOR.PATCH');
}
const output = path.join(root, 'marketplace-output');
const stage = await mkdtemp(path.join(tmpdir(), 'diducc-vsix-'));
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const writeJson = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n');

try {
  if (!existsSync(path.join(source, 'dist/webview/manifest.json'))) {
    throw new Error('Missing built webview; run the Marketplace build before packaging.');
  }
  const manifest = await json(path.join(source, 'package.json'));
  if (manifest.name !== 'openchamber' || manifest.publisher !== 'fedaykindev' ||
      !manifest.contributes.commands.some(({ command }) => command === 'openchamber.openAgentControlCenter')) {
    throw new Error('Upstream manifest changed or Agent Control Center is absent; review before packaging.');
  }
  Object.assign(manifest, {
    name: 'diducc-agent-center', displayName: 'Diducc Agent Center', publisher: 'diducc',
    version, description: 'Monitor AI coding agents and subagents in VS Code. Unofficial OpenChamber fork.',
    repository: { type: 'git', url: 'https://github.com/diducc/openchamber-subagents.git' },
    homepage: 'https://github.com/diducc/openchamber-subagents',
    bugs: { url: 'https://github.com/diducc/openchamber-subagents/issues' },
    keywords: ['ai', 'coding', 'agents', 'subagents', 'opencode', 'openchamber'],
    icon: 'assets/app-icon.png',
  });
  // This is a prebuilt VSIX: do not run the upstream prepublish script or ship workspace dependencies.
  for (const key of ['private', 'scripts', 'dependencies', 'devDependencies', 'qna', 'files']) delete manifest[key];
  manifest.files = ['dist/**', 'assets/**', 'l10n/**', 'package.nls*.json', 'LICENSE', 'README.md', 'THIRD-PARTY-*.txt'];
  for (const command of manifest.contributes.commands) command.category = 'Diducc Agent Center';
  for (const view of manifest.contributes.viewsContainers.activitybar) view.title = 'Diducc Agent Center';
  for (const submenu of manifest.contributes.submenus ?? []) submenu.label = 'Diducc Agent Center';
  manifest.contributes.configuration.title = 'Diducc Agent Center';

  await writeJson(path.join(stage, 'package.json'), manifest);
  for (const entry of ['dist', 'assets', 'l10n']) await cp(path.join(source, entry), path.join(stage, entry), { recursive: true });
  const html = path.join(stage, 'dist/webview/index.html');
  await writeFile(html, (await readFile(html, 'utf8')).replace('<title>OpenChamber</title>', '<title>Diducc Agent Center</title>'));
  for (const entry of await readdir(source)) {
    if (/^package\.nls(?:\..+)?\.json$/.test(entry)) {
      const strings = await json(path.join(source, entry));
      if (strings['command.attachExplorerToChat.title']) strings['command.attachExplorerToChat.title'] = strings['command.attachExplorerToChat.title'].replaceAll('OpenChamber', 'Diducc Agent Center');
      await writeJson(path.join(stage, entry), strings);
    }
  }
  await cp(path.join(root, 'marketplace/README.md'), path.join(stage, 'README.md'));
  const license = await readFile(path.join(source, 'LICENSE'), 'utf8');
  const rootLicense = await readFile(path.join(root, 'LICENSE'), 'utf8');
  await writeFile(path.join(stage, 'LICENSE'), license + '\n' + rootLicense);
  await cp(path.join(root, 'marketplace/logo.svg'), path.join(stage, 'assets/diducc-logo.svg'));
  await sharp(path.join(root, 'marketplace/logo.svg')).resize(256, 256).png().toFile(path.join(stage, 'assets/app-icon.png'));
  const mark = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 5.5h5.5a6.5 6.5 0 0 1 0 13H4.5z"/><path d="M4.5 12h6.5l6.5-5m-6.5 5 6.5 5"/><circle cx="18.5" cy="6.5" r="1.5"/><circle cx="18.5" cy="17.5" r="1.5"/></g></svg>`;
  for (const [file, color] of Object.entries({ 'icon.svg': 'currentColor', 'icon-titlebar.svg': '#C5C5C5', 'icon-scm-titlebar.svg': '#C5C5C5' })) {
    await writeFile(path.join(stage, 'assets', file), mark(color));
  }

  // Include notices for the complete installed dependency inventory. This is intentionally
  // conservative: bundles can include workers and asset-only dependencies not in module reports.
  const entries = [];
  for (const file of ['marketplace/licenses/opencode.txt', 'marketplace/licenses/remix-icon.txt', 'packages/sdk/LICENSE', 'packages/ui/src/lib/ghostty/LICENSE-T3CODE',
    'packages/ui/src/lib/ghostty/fonts/LICENSE', 'packages/ui/src/lib/ghostty/vendor/LICENSE']) {
    entries.push(file + '\n' + await readFile(path.join(root, file), 'utf8'));
  }
  const missing = [];
  for (const item of await readdir(path.join(root, 'node_modules/.bun'))) {
    const modules = path.join(root, 'node_modules/.bun', item, 'node_modules');
    if (!existsSync(modules)) continue;
    const name = item.slice(0, item.indexOf('@', 1)).replace('+', '/');
    const dir = path.join(modules, name);
    if (!existsSync(path.join(dir, 'package.json'))) continue;
    const pkg = await json(path.join(dir, 'package.json'));
    const files = (await readdir(dir, { withFileTypes: true })).filter((file) =>
      file.isFile() && /^(licen[cs]e|copying|notice|copyright)([._-]|$)/i.test(file.name));
    if (files.length === 0) {
      missing.push(`${pkg.name}@${pkg.version}: ${JSON.stringify(pkg.license ?? 'not declared')}`);
      continue;
    }
    const sections = await Promise.all(files.map(async (file) => `--- ${file.name} ---\n${await readFile(path.join(dir, file.name), 'utf8')}`));
    entries.push(`${pkg.name}@${pkg.version}\n${sections.join('\n\n')}`);
  }
  await writeFile(path.join(stage, 'THIRD-PARTY-NOTICES.txt'), 'License notices from the installed dependency inventory (includes build-only packages).\n\n' + [...new Set(entries)].sort().join('\n\n==========\n\n'));
  await writeFile(path.join(stage, 'THIRD-PARTY-LICENSE-INVENTORY.txt'), 'Packages without a top-level license file (including build-only packages); declarations are not license texts.\n\n' + [...new Set(missing)].sort().join('\n') + '\n');
  await mkdir(output, { recursive: true });
  const vsix = path.join(output, `diducc-agent-center-${version}.vsix`);
  execFileSync(process.execPath, [path.join(source, 'node_modules/@vscode/vsce/vsce'), 'package',
    '--no-dependencies', '--out', vsix], { cwd: stage, stdio: 'inherit' });
  console.log(vsix);
} finally {
  await rm(stage, { recursive: true, force: true });
}
