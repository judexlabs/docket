import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { verifyReleaseTag } from './verify-release-tag.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..');

const SCRIPT_PATH = resolve(import.meta.dirname, 'verify-release-tag.mjs');

const tempDirs: string[] = [];

function createTempRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'docket-release-tag-'));

  tempDirs.push(dir);

  return dir;
}

function writeJson(rootDir: string, relativePath: string, value: unknown) {
  const target = join(rootDir, relativePath);

  mkdirSync(dirname(target), { recursive: true });

  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writeText(rootDir: string, relativePath: string, content: string) {
  const target = join(rootDir, relativePath);

  mkdirSync(dirname(target), { recursive: true });

  writeFileSync(target, content, 'utf8');
}

function seedWorkspace(
  rootDir: string,
  versions: {
    protocol?: string;
    cli?: string;
    mcp?: string;
    plugin?: string;
  } = {},
) {
  const protocolVersion = versions.protocol ?? '0.1.0';

  const cliVersion = versions.cli ?? '0.1.0';

  const mcpVersion = versions.mcp ?? '0.1.0';

  const pluginVersion = versions.plugin ?? mcpVersion;

  writeJson(rootDir, 'packages/protocol/package.json', {
    name: '@judexlabs/docket-protocol',
    version: protocolVersion,
  });

  writeText(
    rootDir,
    'packages/protocol/CHANGELOG.md',
    [
      '# Changelog',
      '',
      `## [${protocolVersion}] - 2026-12-24`,
      '',
      '### Added',
      '',
      '- Protocol release notes.',
      '',
      `[${protocolVersion}]: https://github.com/judexlabs/docket/releases/tag/%40judexlabs%2Fdocket-protocol%40${protocolVersion}`,
      '',
    ].join('\n'),
  );

  writeJson(rootDir, 'packages/cli/package.json', {
    name: '@judexlabs/docket',
    version: cliVersion,
  });

  writeText(
    rootDir,
    'packages/cli/CHANGELOG.md',
    [
      '# Changelog',
      '',
      `## [${cliVersion}] - 2026-12-24`,
      '',
      '### Added',
      '',
      '- CLI release notes.',
      '',
    ].join('\n'),
  );

  writeJson(rootDir, 'packages/mcp/package.json', {
    name: '@judexlabs/docket-mcp',
    version: mcpVersion,
  });

  writeText(
    rootDir,
    'packages/mcp/CHANGELOG.md',
    [
      '# Changelog',
      '',
      `## [${mcpVersion}] - 2026-12-24`,
      '',
      '### Added',
      '',
      '- MCP release notes.',
      '',
    ].join('\n'),
  );

  writeJson(rootDir, '.agents/plugins/marketplace.json', {
    name: 'docket',
    interface: { displayName: 'Docket' },
    plugins: [
      {
        name: 'docket',
        source: { source: 'local', path: './plugins/docket' },
      },
    ],
  });

  writeJson(rootDir, '.claude-plugin/marketplace.json', {
    name: 'docket',
    plugins: [
      {
        name: 'docket',
        version: pluginVersion,
        source: './plugins/docket',
      },
    ],
  });

  writeJson(rootDir, 'plugins/docket/.antigravity-plugin/plugin.json', {
    name: 'docket',
    version: pluginVersion,
  });

  writeJson(rootDir, 'plugins/docket/.claude-plugin/plugin.json', {
    name: 'docket',
    version: pluginVersion,
  });

  writeJson(rootDir, 'plugins/docket/.codex-plugin/plugin.json', {
    name: 'docket',
    version: pluginVersion,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('verifyReleaseTag', () => {
  it('verifies the current repository at 0.1.0 for all three packages', () => {
    const protocol = verifyReleaseTag({
      tag: '@judexlabs/docket-protocol@0.1.0',
      rootDir: REPO_ROOT,
    });

    expect(protocol.packageName).toBe('@judexlabs/docket-protocol');
    expect(protocol.version).toBe('0.1.0');
    expect(protocol.isPrerelease).toBe(false);
    expect(protocol.distTag).toBe('latest');
    expect(protocol.isLatestRelease).toBe(true);
    expect(protocol.releaseNotes).toContain('0.1.0');

    const cli = verifyReleaseTag({
      tag: '@judexlabs/docket@0.1.0',
      rootDir: REPO_ROOT,
    });

    expect(cli.packageName).toBe('@judexlabs/docket');
    expect(cli.version).toBe('0.1.0');
    expect(cli.isPrerelease).toBe(false);
    expect(cli.distTag).toBe('latest');
    expect(cli.isLatestRelease).toBe(true);
    expect(cli.releaseNotes).toContain('0.1.0');

    const mcp = verifyReleaseTag({
      tag: '@judexlabs/docket-mcp@0.1.0',
      rootDir: REPO_ROOT,
    });

    expect(mcp.packageName).toBe('@judexlabs/docket-mcp');
    expect(mcp.version).toBe('0.1.0');
    expect(mcp.isPrerelease).toBe(false);
    expect(mcp.distTag).toBe('latest');
    expect(mcp.isLatestRelease).toBe(true);
    expect(mcp.releaseNotes).toContain('0.1.0');
  });

  it('extracts prerelease metadata and isolates the target changelog section', () => {
    const rootDir = createTempRoot();

    seedWorkspace(rootDir, {
      protocol: '0.2.0-rc.1',
      cli: '0.2.0-beta.2',
      mcp: '0.2.0-alpha.1',
    });

    writeText(
      rootDir,
      'packages/protocol/CHANGELOG.md',
      [
        '# Changelog',
        '',
        '## [0.2.0-rc.1] - 2026-12-25',
        '',
        '### Changed',
        '',
        '- Candidate protocol change.',
        '',
        '## [0.1.0] - 2026-12-24',
        '',
        '### Added',
        '',
        '- Initial protocol release.',
        '',
        '[0.2.0-rc.1]: https://github.com/judexlabs/docket/compare/@judexlabs/docket-protocol@0.1.0...@judexlabs/docket-protocol@0.2.0-rc.1',
        '[0.1.0]: https://github.com/judexlabs/docket/releases/tag/%40judexlabs%2Fdocket-protocol%400.1.0',
        '',
      ].join('\n'),
    );

    const protocol = verifyReleaseTag({
      tag: '@judexlabs/docket-protocol@0.2.0-rc.1',
      rootDir,
    });

    expect(protocol).toMatchObject({
      packageName: '@judexlabs/docket-protocol',
      version: '0.2.0-rc.1',
      isPrerelease: true,
      distTag: 'next',
      isLatestRelease: false,
    });

    expect(protocol.releaseNotes).toContain('Candidate protocol change.');
    expect(protocol.releaseNotes).not.toContain('Initial protocol release.');

    const cli = verifyReleaseTag({
      tag: '@judexlabs/docket@0.2.0-beta.2',
      rootDir,
    });

    expect(cli).toMatchObject({
      packageName: '@judexlabs/docket',
      version: '0.2.0-beta.2',
      isPrerelease: true,
      distTag: 'next',
      isLatestRelease: false,
    });

    const mcp = verifyReleaseTag({
      tag: '@judexlabs/docket-mcp@0.2.0-alpha.1',
      rootDir,
    });

    expect(mcp).toMatchObject({
      packageName: '@judexlabs/docket-mcp',
      version: '0.2.0-alpha.1',
      isPrerelease: true,
      distTag: 'next',
      isLatestRelease: false,
    });
  });

  it('rejects unknown package tags and malformed tag strings', () => {
    const rootDir = createTempRoot();

    seedWorkspace(rootDir);

    expect(() => verifyReleaseTag({ tag: '@judexlabs/docket-web@0.1.0', rootDir })).toThrow(
      /unknown package/i,
    );

    expect(() => verifyReleaseTag({ tag: 'docket@0.1.0', rootDir })).toThrow();

    expect(() => verifyReleaseTag({ tag: '@judexlabs/docket@v0.1.0', rootDir })).toThrow(
      /semver|version/i,
    );

    expect(() => verifyReleaseTag({ tag: '', rootDir })).toThrow();
  });

  it('rejects mismatched package.json version', () => {
    const rootDir = createTempRoot();

    seedWorkspace(rootDir, { cli: '0.1.1' });

    expect(() => verifyReleaseTag({ tag: '@judexlabs/docket@0.1.0', rootDir })).toThrow(
      /version mismatch/i,
    );
  });

  it('rejects missing or empty changelog section', () => {
    const rootDir = createTempRoot();

    seedWorkspace(rootDir);

    writeText(
      rootDir,
      'packages/protocol/CHANGELOG.md',
      '# Changelog\n\n## [0.0.9] - 2026-12-20\n\n- Old entry.\n',
    );

    expect(() => verifyReleaseTag({ tag: '@judexlabs/docket-protocol@0.1.0', rootDir })).toThrow(
      /CHANGELOG\.md/i,
    );

    writeText(
      rootDir,
      'packages/cli/CHANGELOG.md',
      '# Changelog\n\n## [0.1.0] - 2026-12-24\n\n[0.1.0]: https://example.com\n',
    );

    expect(() => verifyReleaseTag({ tag: '@judexlabs/docket@0.1.0', rootDir })).toThrow(/empty/i);
  });

  it('rejects mismatched versions across the 4 versioned plugin/marketplace manifests for docket-mcp', () => {
    const versionedManifestPaths = [
      '.claude-plugin/marketplace.json',
      'plugins/docket/.antigravity-plugin/plugin.json',
      'plugins/docket/.claude-plugin/plugin.json',
      'plugins/docket/.codex-plugin/plugin.json',
    ];

    for (const manifestPath of versionedManifestPaths) {
      const rootDir = createTempRoot();

      seedWorkspace(rootDir, { mcp: '0.2.0', plugin: '0.2.0' });

      if (manifestPath === '.claude-plugin/marketplace.json') {
        writeJson(rootDir, manifestPath, {
          name: 'docket',
          plugins: [{ name: 'docket', version: '0.1.0', source: './plugins/docket' }],
        });
      } else {
        writeJson(rootDir, manifestPath, { name: 'docket', version: '0.1.0' });
      }

      expect(() => verifyReleaseTag({ tag: '@judexlabs/docket-mcp@0.2.0', rootDir })).toThrow(
        new RegExp(manifestPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      );
    }
  });

  it('rejects broken path or mismatched optional version in .agents/plugins/marketplace.json', () => {
    const brokenAgentsRoot = createTempRoot();

    seedWorkspace(brokenAgentsRoot, { mcp: '0.2.0', plugin: '0.2.0' });

    writeJson(brokenAgentsRoot, '.agents/plugins/marketplace.json', {
      name: 'docket',
      plugins: [{ name: 'docket', source: { source: 'local', path: './wrong/path' } }],
    });

    expect(() =>
      verifyReleaseTag({ tag: '@judexlabs/docket-mcp@0.2.0', rootDir: brokenAgentsRoot }),
    ).toThrow(/marketplace\.json/);

    const mismatchedAgentsVersionRoot = createTempRoot();

    seedWorkspace(mismatchedAgentsVersionRoot, { mcp: '0.2.0', plugin: '0.2.0' });

    writeJson(mismatchedAgentsVersionRoot, '.agents/plugins/marketplace.json', {
      name: 'docket',
      plugins: [
        {
          name: 'docket',
          version: '0.1.0',
          source: { source: 'local', path: './plugins/docket' },
        },
      ],
    });

    expect(() =>
      verifyReleaseTag({
        tag: '@judexlabs/docket-mcp@0.2.0',
        rootDir: mismatchedAgentsVersionRoot,
      }),
    ).toThrow(/marketplace\.json/);
  });

  it('allows independent versioning of protocol and cli without checking mcp plugin manifests', () => {
    const rootDir = createTempRoot();

    seedWorkspace(rootDir, { protocol: '0.3.0', cli: '0.4.0', mcp: '0.1.0', plugin: '0.1.0' });

    expect(verifyReleaseTag({ tag: '@judexlabs/docket-protocol@0.3.0', rootDir }).version).toBe(
      '0.3.0',
    );

    expect(verifyReleaseTag({ tag: '@judexlabs/docket@0.4.0', rootDir }).version).toBe('0.4.0');
  });
});

describe('verify-release-tag CLI', () => {
  let cliRoot = '';
  let githubOutputPath = '';
  let notesOutPath = '';
  let cliStatus: number | null = null;
  let failingStatus: number | null = null;
  let failingStderr = '';

  beforeAll(() => {
    cliRoot = mkdtempSync(join(tmpdir(), 'docket-release-cli-'));

    seedWorkspace(cliRoot, { mcp: '0.2.0-rc.1', plugin: '0.2.0-rc.1' });

    githubOutputPath = join(cliRoot, 'github-output.txt');

    notesOutPath = join(cliRoot, 'out', 'release-notes.md');

    writeFileSync(githubOutputPath, '', 'utf8');

    const cliResult = spawnSync(
      process.execPath,
      [
        SCRIPT_PATH,
        '--tag',
        '@judexlabs/docket-mcp@0.2.0-rc.1',
        '--root',
        cliRoot,
        '--github-output',
        githubOutputPath,
        '--notes-out',
        notesOutPath,
      ],
      { encoding: 'utf8' },
    );

    cliStatus = cliResult.status;

    const failingResult = spawnSync(
      process.execPath,
      [SCRIPT_PATH, '--tag', '@judexlabs/docket-mcp@9.9.9', '--root', cliRoot],
      { encoding: 'utf8' },
    );

    failingStatus = failingResult.status;

    failingStderr = failingResult.stderr ?? '';
  });

  afterAll(() => {
    if (cliRoot) {
      rmSync(cliRoot, { recursive: true, force: true });
    }
  });

  it('writes --github-output and --notes-out on valid tag', () => {
    expect(cliStatus).toBe(0);

    const ghOutput = readFileSync(githubOutputPath, 'utf8');

    expect(ghOutput).toContain('package_name=@judexlabs/docket-mcp\n');
    expect(ghOutput).toContain('version=0.2.0-rc.1\n');
    expect(ghOutput).toContain('is_prerelease=true\n');
    expect(ghOutput).toContain('dist_tag=next\n');
    expect(ghOutput).toContain('is_latest_release=false\n');

    const notes = readFileSync(notesOutPath, 'utf8');

    expect(notes).toContain('## [0.2.0-rc.1]');
    expect(notes).toContain('MCP release notes.');
  });

  it('exits non-zero when verification fails', () => {
    expect(failingStatus).toBe(1);
    expect(failingStderr).toContain('Version mismatch');
  });
});
