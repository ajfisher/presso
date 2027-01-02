import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const starter = fileURLToPath(new URL('../starter/', import.meta.url));

export interface CreateDeckOptions {
  cwd?: string;
  serverDependency?: string;
  singleFile?: boolean;
}

export function parseCreateArgs(args: string[], usage: string) {
  const { positionals, values } = parseArgs({
    args, allowPositionals: true, options: { 'single-file': { type: 'boolean' } }
  });
  if (positionals.length !== 1 || !positionals[0]) throw new Error(usage);
  return { target: positionals[0], singleFile: values['single-file'] ?? false };
}

export async function createDeck(targetDir: string, options: CreateDeckOptions = {}): Promise<void> {
  const root = path.resolve(targetDir);
  const existing = await fs.readdir(root).catch(() => undefined);
  if (existing && existing.length > 0) {
    throw new Error(`Target directory is not empty: ${root}`);
  }
  await fs.mkdir(root, { recursive: true });
  const serverDependency = options.serverDependency ?? await resolveServerDependency(root, options.cwd ?? process.cwd());
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: packageName(path.basename(root)),
    type: 'module',
    scripts: {
      dev: 'presso dev',
      stats: 'presso stats',
      check: 'presso check',
      snapshot: 'presso snapshot',
      build: 'presso build',
      pdf: 'presso pdf',
      transcript: 'presso transcript',
      deploy: 'presso deploy'
    },
    devDependencies: {
      '@ajfisher/presso-server': serverDependency
    }
  }, null, 2) + '\n');
  const source = options.singleFile
    ? "{ type: 'file', path: './slides.md' }"
    : "{ type: 'folder', path: './slides' }";
  await fs.writeFile(path.join(root, 'presso.config.ts'), `export default {
  title: 'Will it hold?',
  author: 'Presso',
  source: ${source},
  theme: './theme.css',
  timing: { length: '5:00' },
  notes: { public: false, defaultPrintLayout: 'page' }
};
`);
  for (const file of ['assets', 'theme.css', 'README.md']) {
    await fs.cp(path.join(starter, file), path.join(root, file), { recursive: true });
  }
  const slides = path.join(starter, 'slides');
  if (options.singleFile) {
    const files = (await fs.readdir(slides)).filter(file => file.endsWith('.md')).sort();
    const sections = [];
    for (const file of files) {
      sections.push('::slide\n' + await fs.readFile(path.join(slides, file), 'utf8'));
    }
    await fs.writeFile(path.join(root, 'slides.md'), sections.join('\n'));
  } else {
    await fs.cp(slides, path.join(root, 'slides'), { recursive: true });
  }
}

async function resolveServerDependency(targetDir: string, cwd: string): Promise<string> {
  const workspaceRoot = await findWorkspaceRoot(cwd);
  if (!workspaceRoot) {
    return `^${await packageVersion()}`;
  }
  const serverPackage = path.join(workspaceRoot, 'packages/server');
  const stat = await fs.stat(serverPackage).catch(() => undefined);
  if (!stat?.isDirectory()) {
    return `^${await packageVersion()}`;
  }
  return `file:${toPackageRelativePath(path.relative(targetDir, serverPackage))}`;
}

async function packageVersion(): Promise<string> {
  const packageJson = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string };
  if (!packageJson.version) throw new Error('@ajfisher/presso-create package.json must define a version.');
  return packageJson.version;
}

async function findWorkspaceRoot(startDir: string): Promise<string | undefined> {
  let current = path.resolve(startDir);
  while (true) {
    const packageJsonPath = path.join(current, 'package.json');
    const packageJson = await fs.readFile(packageJsonPath, 'utf8').catch(() => undefined);
    if (packageJson) {
      const parsed = JSON.parse(packageJson) as { workspaces?: unknown };
      if (Array.isArray(parsed.workspaces) && parsed.workspaces.includes('packages/*')) {
        return current;
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

function packageName(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'presso-deck';
}

function toPackageRelativePath(value: string): string {
  const relative = value.split(path.sep).join('/');
  return relative.startsWith('.') ? relative : `./${relative}`;
}
