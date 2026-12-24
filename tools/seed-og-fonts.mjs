import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_BUCKET = 'docket-exhibits';

const FONT_FILES = [
  'Inter-Regular.ttf',
  'Inter-Bold.ttf',
  'JetBrainsMono-Regular.ttf',
  'NotoSansSC-Regular.ttf',
];

function parseArgs(argv) {
  let fontsDir = '';
  let bucket = DEFAULT_BUCKET;
  let mode = '--local';
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--dir' && i + 1 < argv.length) {
      fontsDir = argv[i + 1];

      i += 1;
    } else if (arg === '--bucket' && i + 1 < argv.length) {
      bucket = argv[i + 1];

      i += 1;
    } else if (arg === '--remote') {
      mode = '--remote';
    } else if (arg === '--local') {
      mode = '--local';
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  if (!fontsDir) {
    throw new Error(
      'Usage: node tools/seed-og-fonts.mjs --dir <fonts-dir> [--bucket docket-exhibits] [--local|--remote] [--dry-run]',
    );
  }

  if (!/^[a-z0-9-]+$/.test(bucket)) {
    throw new Error(`Invalid R2 bucket name: ${bucket}`);
  }

  return { fontsDir: path.resolve(fontsDir), bucket, mode, dryRun };
}

function assertFontFile(filePath) {
  const stats = statSync(filePath);

  if (!stats.isFile() || stats.size < 4) {
    throw new Error(`Expected non-empty font file: ${path.basename(filePath)}`);
  }

  const header = readFileSync(filePath).subarray(0, 4);
  const magicHex = header.toString('hex');
  const magicAscii = header.toString('ascii');

  if (magicHex !== '00010000' && magicAscii !== 'OTTO' && magicAscii !== 'ttcf') {
    throw new Error(
      `Unsupported font signature in ${path.basename(filePath)} (expected TTF/OTF/TTC).`,
    );
  }
}

function main() {
  const { fontsDir, bucket, mode, dryRun } = parseArgs(process.argv.slice(2));

  for (const filename of FONT_FILES) {
    const filePath = path.join(fontsDir, filename);

    assertFontFile(filePath);

    const key = `assets/fonts/${filename}`;

    const args = [
      '--filter',
      '@judexlabs/docket-web',
      'exec',
      'wrangler',
      'r2',
      'object',
      'put',
      `${bucket}/${key}`,
      '--file',
      filePath,
      '--content-type',
      'font/ttf',
      mode,
    ];

    if (dryRun) {
      process.stdout.write(`[dry-run] pnpm ${args.join(' ')}\n`);
    } else {
      process.stdout.write(`Uploading ${key} to ${bucket} (${mode})...\n`);

      execFileSync('pnpm', args, { stdio: 'inherit' });
    }
  }

  process.stdout.write(dryRun ? 'Dry run complete.\n' : 'All OG fonts uploaded.\n');
}

main();
