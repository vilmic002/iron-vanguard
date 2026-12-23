// Builds a playable test version of every branch that is ahead of the checked-out commit.
// Usage: node scripts/previews.mjs dist   (after the published game has been built into dist)
// The versions go to dist/preview/<branch>/, with a list of them at dist/preview/.
// Finished builds are kept in .site-cache/previews and used again until the branch or these scripts change.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'dist', 'preview');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const source = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const injected = source('./preview-isolate.js') + source('./preview-fresh.js');
const recipe = createHash('sha256').update(source('./previews.mjs') + injected).digest('hex').slice(0, 12);
const store = resolve('.site-cache/previews');

/** Build one branch into the store. Its own service worker is left out: test versions are always loaded fresh. */
function build(ref, slug, branch, target) {
  const work = mkdtempSync(join(tmpdir(), 'preview-'));
  try {
    git('worktree', 'add', '--detach', '--force', work, ref);
    const run = (command, ...args) =>
      execFileSync(command, args, { cwd: work, stdio: 'inherit', timeout: 300_000, env: { ...process.env, PREVIEW_BRANCH: branch } });
    run('npm', 'ci', '--no-audit', '--no-fund');
    run('npx', 'vite', 'build', '--outDir', 'dist', '--emptyOutDir');

    // The page is prepared before anything is published, so a failure cannot leave a version without separate saves.
    const built = join(work, 'dist');
    rmSync(join(built, 'sw.js'), { force: true });
    const page = join(built, 'index.html');
    const html = readFileSync(page, 'utf8');
    if (!html.includes('<head>')) throw new Error('index.html has no <head>');
    writeFileSync(page, html.replaceAll('Iron Vanguard', `Test ${slug}`).replace('<head>', () => `<head>\n<script>\n${injected}</script>`));
    const manifest = join(built, 'manifest.webmanifest');
    if (existsSync(manifest)) writeFileSync(manifest, readFileSync(manifest, 'utf8').replaceAll('Iron Vanguard', `Test ${slug}`));
    // Renamed only when complete, so an interrupted run cannot leave half a version in the store.
    cpSync(built, `${target}.part`, { recursive: true });
    renameSync(`${target}.part`, target);
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', work], { stdio: 'ignore' });
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
mkdirSync(store, { recursive: true });

const rows = [];
const used = new Set();
const refs = git('for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/remotes/origin').split('\n');
for (const ref of refs) {
  const branch = ref.replace('refs/remotes/origin/', '');
  if (branch === 'HEAD' || branch === 'main' || git('rev-list', '--count', `HEAD..${ref}`) === '0') continue;
  const slug = branch.replace(/[^\w-]+/g, '-');
  const [time, subject] = git('log', '-1', '--format=%ct%n%s', ref).split('\n');
  let link = `<a href="${slug}/">${escape(branch)}</a>`;
  try {
    const name = `${slug}-${git('rev-parse', ref)}-${recipe}`;
    const ready = join(store, name);
    if (!existsSync(ready)) build(ref, slug, branch, ready);
    used.add(name);
    cpSync(ready, join(out, slug), { recursive: true });
  } catch (error) {
    console.error(`::warning::Test version of ${branch} failed: ${error.message}`);
    link = `${escape(branch)} (nepodarilo sa zostaviť)`;
  }
  const when = new Date(time * 1000).toLocaleString('sk-SK', { timeZone: 'Europe/Bratislava', dateStyle: 'medium', timeStyle: 'short' });
  rows.push(`<li>${link}<p>${escape(subject)}<br>${when}</p></li>`);
}

for (const name of readdirSync(store)) if (!used.has(name)) rmSync(join(store, name), { recursive: true });

// The stylesheet has to be a separate "./" file that does not exist next to the published game: a service worker from
// before test versions existed then fails to store this page as the published game's offline page.
writeFileSync(
  join(out, 'list.css'),
  'body{margin:0;padding:2rem max(1.5rem,env(safe-area-inset-left));background:#14100c;color:#e8dccb;font:17px/1.5 system-ui}' +
    'ul{list-style:none;padding:0}a{display:block;padding:.6rem 0;color:#ffb454;font-weight:600}p{margin:0 0 1rem;opacity:.8}',
);
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Iron Vanguard: skúšobné verzie</title>
<link rel="stylesheet" href="./list.css">
</head>
<body>
<h1>Skúšobné verzie</h1>
<p>Každá má vlastný postup a nastavenia. Zverejnenú hru neovplyvnia.</p>
<ul>
${rows.join('\n') || '<li>Žiadna vetva nemá nič nové oproti zverejnenej hre.</li>'}
</ul>
<a href="../">Zverejnená hra</a>
</body>
</html>
`,
);
