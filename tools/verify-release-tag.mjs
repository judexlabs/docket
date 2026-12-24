import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PACKAGE_DIRS = Object.freeze({
  '@judexlabs/docket-protocol': 'packages/protocol',
  '@judexlabs/docket': 'packages/cli',
  '@judexlabs/docket-mcp': 'packages/mcp',
});

const SEMVER_RE =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

const TAG_RE = /^(@judexlabs\/[a-z0-9-]+)@(.+)$/;

const VERSIONED_PLUGIN_MANIFESTS = [
  'plugins/docket/.antigravity-plugin/plugin.json',
  'plugins/docket/.claude-plugin/plugin.json',
  'plugins/docket/.codex-plugin/plugin.json',
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readJsonFile(rootDir, relativePath) {
  const fullPath = path.resolve(rootDir, relativePath);
  let raw;

  try {
    raw = readFileSync(fullPath, 'utf8');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(`Failed to read ${relativePath}: ${message}`);
  }

  try {
    return JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(`Invalid JSON in ${relativePath}: ${message}`);
  }
}

function parseReleaseTag(tag) {
  if (typeof tag !== 'string' || tag.length === 0 || tag.trim() !== tag) {
    throw new Error(`Invalid release tag: ${String(tag)}`);
  }

  const tagMatch = TAG_RE.exec(tag);

  if (!tagMatch) {
    throw new Error(`Invalid release tag format (expected @judexlabs/<pkg>@<semver>): ${tag}`);
  }

  const [, packageName, version] = tagMatch;
  const packageDir = PACKAGE_DIRS[packageName];

  if (!packageDir) {
    throw new Error(`Unknown package in release tag: ${packageName}`);
  }

  const semverMatch = SEMVER_RE.exec(version);

  if (!semverMatch) {
    throw new Error(`Invalid SemVer version in release tag "${tag}": ${version}`);
  }

  const isPrerelease = Boolean(semverMatch[1]);

  return {
    packageName,
    packageDir,
    version,
    isPrerelease,
    distTag: isPrerelease ? 'next' : 'latest',
    isLatestRelease: !isPrerelease,
  };
}

function verifyPackageJson(rootDir, packageDir, packageName, version) {
  const relativePath = `${packageDir}/package.json`;
  const pkg = readJsonFile(rootDir, relativePath);

  if (!pkg || typeof pkg !== 'object') {
    throw new Error(`Expected JSON object in ${relativePath}`);
  }

  if (pkg.name !== packageName) {
    throw new Error(
      `Package name mismatch in ${relativePath}: expected "${packageName}", found "${String(pkg.name)}"`,
    );
  }

  if (pkg.version !== version) {
    throw new Error(
      `Version mismatch in ${relativePath}: expected "${version}", found "${String(pkg.version)}"`,
    );
  }
}

function extractChangelogSection(rootDir, packageDir, version) {
  const relativePath = `${packageDir}/CHANGELOG.md`;
  const fullPath = path.resolve(rootDir, relativePath);
  let raw;

  try {
    raw = readFileSync(fullPath, 'utf8');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(`Failed to read ${relativePath}: ${message}`);
  }

  const lines = raw.split(/\r?\n/);
  const headingRe = new RegExp(`^##\\s+\\[${escapeRegExp(version)}\\](?:\\s+-\\s+.*|\\s*)$`);
  const nextSectionRe = /^##\s+\[/;
  const linkRefRe = /^\s*\[[^\]]+\]:\s+\S+/;

  const startIdx = lines.findIndex((line) => headingRe.test(line.trimEnd()));

  if (startIdx === -1) {
    throw new Error(`Missing "## [${version}]" section in ${relativePath}`);
  }

  const headingLine = lines[startIdx].trimEnd();
  const sectionLines = [];

  for (let i = startIdx + 1; i < lines.length; i += 1) {
    if (nextSectionRe.test(lines[i])) {
      break;
    }

    sectionLines.push(lines[i]);
  }

  while (sectionLines.length > 0) {
    const tail = sectionLines[sectionLines.length - 1].trim();

    if (tail.length === 0 || linkRefRe.test(tail)) {
      sectionLines.pop();
    } else {
      break;
    }
  }

  while (sectionLines.length > 0 && sectionLines[0].trim().length === 0) {
    sectionLines.shift();
  }

  const body = sectionLines.join('\n').trim();

  if (body.length === 0) {
    throw new Error(`Release notes section "## [${version}]" in ${relativePath} is empty.`);
  }

  return `${headingLine}\n\n${body}`;
}

function verifyMcpManifests(rootDir, version) {
  const agentsPath = '.agents/plugins/marketplace.json';
  const agentsMarketplace = readJsonFile(rootDir, agentsPath);

  const agentsPlugin = Array.isArray(agentsMarketplace?.plugins)
    ? agentsMarketplace.plugins.find((entry) => entry?.name === 'docket')
    : undefined;

  if (!agentsPlugin || agentsPlugin?.source?.path !== './plugins/docket') {
    throw new Error(
      `Invalid ${agentsPath}: expected plugin "docket" with source.path "./plugins/docket"`,
    );
  }

  if (agentsMarketplace.version !== undefined && agentsMarketplace.version !== version) {
    throw new Error(
      `Version mismatch in ${agentsPath}: expected "${version}", found "${String(agentsMarketplace.version)}"`,
    );
  }

  if (agentsPlugin.version !== undefined && agentsPlugin.version !== version) {
    throw new Error(
      `Version mismatch in ${agentsPath}: expected "${version}", found "${String(agentsPlugin.version)}"`,
    );
  }

  const claudeMarketplacePath = '.claude-plugin/marketplace.json';
  const claudeMarketplace = readJsonFile(rootDir, claudeMarketplacePath);

  const claudePlugin = Array.isArray(claudeMarketplace?.plugins)
    ? claudeMarketplace.plugins.find((entry) => entry?.name === 'docket')
    : undefined;

  if (!claudePlugin || claudePlugin.version !== version) {
    throw new Error(
      `Version mismatch in ${claudeMarketplacePath}: expected "${version}", found "${String(claudePlugin?.version)}"`,
    );
  }

  for (const manifestPath of VERSIONED_PLUGIN_MANIFESTS) {
    const manifest = readJsonFile(rootDir, manifestPath);

    if (manifest?.name !== 'docket') {
      throw new Error(
        `Invalid plugin name in ${manifestPath}: expected "docket", found "${String(manifest?.name)}"`,
      );
    }

    if (manifest?.version !== version) {
      throw new Error(
        `Version mismatch in ${manifestPath}: expected "${version}", found "${String(manifest?.version)}"`,
      );
    }
  }
}

/**
 * Verifies a release tag against package.json, package CHANGELOG.md, and
 * (for `@judexlabs/docket-mcp`) all 5 plugin/marketplace manifests.
 *
 * @param {{ tag: string; rootDir?: string }} options
 * @returns {{
 *   packageName: string;
 *   version: string;
 *   isPrerelease: boolean;
 *   distTag: string;
 *   isLatestRelease: boolean;
 *   releaseNotes: string;
 * }}
 */
export function verifyReleaseTag({ tag, rootDir = process.cwd() }) {
  const parsed = parseReleaseTag(tag);
  const resolvedRoot = path.resolve(rootDir);

  verifyPackageJson(resolvedRoot, parsed.packageDir, parsed.packageName, parsed.version);

  const releaseNotes = extractChangelogSection(resolvedRoot, parsed.packageDir, parsed.version);

  if (parsed.packageName === '@judexlabs/docket-mcp') {
    verifyMcpManifests(resolvedRoot, parsed.version);
  }

  return {
    packageName: parsed.packageName,
    version: parsed.version,
    isPrerelease: parsed.isPrerelease,
    distTag: parsed.distTag,
    isLatestRelease: parsed.isLatestRelease,
    releaseNotes,
  };
}

function readOptionValue(argv, index, flag) {
  const value = argv[index + 1];

  if (!value) {
    throw new Error(`Missing value for ${flag}`);
  }

  return value;
}

function parseCliArgs(argv) {
  let tag = process.env.GITHUB_REF_NAME ?? '';
  let rootDir = process.cwd();
  let githubOutput = '';
  let notesOut = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--tag') {
      tag = readOptionValue(argv, i, '--tag');

      i += 1;
    } else if (arg?.startsWith('--tag=')) {
      tag = arg.slice('--tag='.length);
    } else if (arg === '--root' || arg === '--root-dir') {
      rootDir = readOptionValue(argv, i, arg);

      i += 1;
    } else if (arg?.startsWith('--root=')) {
      rootDir = arg.slice('--root='.length);
    } else if (arg?.startsWith('--root-dir=')) {
      rootDir = arg.slice('--root-dir='.length);
    } else if (arg === '--github-output') {
      githubOutput = readOptionValue(argv, i, '--github-output');

      i += 1;
    } else if (arg?.startsWith('--github-output=')) {
      githubOutput = arg.slice('--github-output='.length);
    } else if (arg === '--notes-out') {
      notesOut = readOptionValue(argv, i, '--notes-out');

      i += 1;
    } else if (arg?.startsWith('--notes-out=')) {
      notesOut = arg.slice('--notes-out='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { tag, rootDir, githubOutput, notesOut };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  try {
    const cliOptions = parseCliArgs(process.argv.slice(2));

    const result = verifyReleaseTag({
      tag: cliOptions.tag,
      rootDir: cliOptions.rootDir,
    });

    if (cliOptions.githubOutput) {
      const outputLines = [
        `package_name=${result.packageName}`,
        `version=${result.version}`,
        `is_prerelease=${String(result.isPrerelease)}`,
        `dist_tag=${result.distTag}`,
        `is_latest_release=${String(result.isLatestRelease)}`,
        '',
      ].join('\n');

      appendFileSync(cliOptions.githubOutput, outputLines, 'utf8');
    }

    if (cliOptions.notesOut) {
      mkdirSync(path.dirname(cliOptions.notesOut), { recursive: true });

      writeFileSync(cliOptions.notesOut, `${result.releaseNotes}\n`, 'utf8');
    }

    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    process.stderr.write(`verify-release-tag error: ${message}\n`);

    process.exitCode = 1;
  }
}
