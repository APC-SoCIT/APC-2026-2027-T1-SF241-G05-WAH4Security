// Build / dev server for the WAHrden UI. Uses esbuild only, so there is no framework tooling to configure.
import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const serve = process.argv.includes('--serve');
const outdir = 'dist';

const options = {
  entryPoints: { 'assets/app': 'src/main.tsx' },
  outdir,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  sourcemap: true,
  minify: !serve,
  logLevel: 'info',
  // WAHRDEN_API_URL turns on the real API (for example https://wahrden-api.onrender.com/api/v1). Without it the portal runs on prototype data.
  define: {
    'process.env.NODE_ENV': serve ? '"development"' : '"production"',
    __API_URL__: JSON.stringify(process.env.WAHRDEN_API_URL ?? ''),
  },
};

async function copyStatic() {
  await mkdir(outdir, { recursive: true });
  await cp('index.html', `${outdir}/index.html`);
  if (existsSync('public')) await cp('public', outdir, { recursive: true });
}

if (serve) {
  await rm(outdir, { recursive: true, force: true });
  await copyStatic();
  const ctx = await context(options);
  await ctx.watch();
  const { host, port } = await ctx.serve({ servedir: outdir, port: 5173 });
  console.log(`WAHrden UI running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
} else {
  await rm(outdir, { recursive: true, force: true });
  await copyStatic();
  await build(options);
}
