import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
	bumpVersion,
	formatCommandFailure,
	formatTag,
	isExpectedRemote,
	isValidReleaseVersion,
	normalizeRemoteUrl,
	parseArgs,
	resolveCommand,
	runReleasePrepare,
	validateLockVersion,
} from '../scripts/release-prepare.mjs';

function createReleaseHarness({ commandFailures = {} } = {}) {
	const events = [];
	const commands = [];
	const paths = {
		appDir: 'C:\\repo\\drawio-desktop',
		repoRoot: 'C:\\repo',
		packageJsonPath: 'C:\\repo\\drawio-desktop\\package.json',
		lockPath: 'C:\\repo\\drawio-desktop\\package-lock.json',
	};

	return {
		events,
		commands,
		operations: {
			resolvePaths() {
				events.push('resolvePaths');
				return paths;
			},
			async readPackage(packageJsonPath) {
				events.push(`readPackage:${packageJsonPath}`);
				return packageJsonPath === paths.lockPath ? { version: '1.2.3', packages: { '': { version: '1.2.3' } } } : { version: '1.2.3' };
			},
			requireCleanWorktree(repoRoot) {
				events.push(`requireCleanWorktree:${repoRoot}`);
			},
			readCurrentBranch(repoRoot) {
				events.push(`readCurrentBranch:${repoRoot}`);
				return 'main';
			},
			requireExpectedRemote(repoRoot) {
				events.push(`requireExpectedRemote:${repoRoot}`);
			},
			requireTagDoesNotExist(repoRoot, tag) {
				events.push(`requireTagDoesNotExist:${repoRoot}:${tag}`);
			},
			printPlan() {
				events.push('printPlan');
			},
			async writePackageVersion({ packageJsonPath }, pkg, lock, version) {
				events.push(`writePackageVersion:${packageJsonPath}:${version}`); // CHANGE: record exactly when version mutation would happen.
			},
			requireOnlyReleaseFilesChanged(repoRoot) {
				events.push(`requireOnlyReleaseFilesChanged:${repoRoot}`);
			},
			runCommand(command, args, cwd) {
				const commandLine = `${command} ${args.join(' ')}`.trim();
				commands.push(commandLine);
				events.push(`runCommand:${commandLine}:${cwd}`);

				if (commandFailures[commandLine] != null) {
					throw commandFailures[commandLine];
				}
			},
		},
	};
}

function findEventIndex(events, prefix) {
	const index = events.findIndex((event) => event.startsWith(prefix));

	assert.notEqual(index, -1, `Expected event starting with "${prefix}".\n${events.join('\n')}`);

	return index;
}

test('validates Trellis release semver strings', () => {
	assert.equal(isValidReleaseVersion('1.0.0'), true);
	assert.equal(isValidReleaseVersion('1.0.0-rc.1'), true);
	assert.equal(isValidReleaseVersion('29.0.3-trellis.1'), true);

	assert.equal(isValidReleaseVersion('v1.0.0'), false);
	assert.equal(isValidReleaseVersion('1.0'), false);
	assert.equal(isValidReleaseVersion('1'), false);
	assert.equal(isValidReleaseVersion('1.0.0-'), false);
});

test('formats release tags from exact versions', () => {
	assert.equal(formatTag('1.0.0'), 'v1.0.0');
	assert.equal(formatTag('1.0.0-rc.1'), 'v1.0.0-rc.1');
	assert.throws(() => formatTag('v1.0.0'), /Invalid release version/);
});

test('computes stable version bumps', () => {
	assert.equal(bumpVersion('1.2.3', 'patch'), '1.2.4');
	assert.equal(bumpVersion('1.2.3', 'minor'), '1.3.0');
	assert.equal(bumpVersion('1.2.3', 'major'), '2.0.0');
	assert.equal(bumpVersion('1.2.3-rc.1', 'patch'), '1.2.4');
	assert.throws(() => bumpVersion('1.2.3', 'rc'), /Unsupported bump/);
});

test('parses release CLI arguments', () => {
	assert.deepEqual(parseArgs(['--dry-run', '1.0.0-rc.1']), {
		dryRun: true,
		help: false,
		bump: null,
		exactVersion: '1.0.0-rc.1',
	});
	assert.deepEqual(parseArgs(['--bump=patch']), {
		dryRun: false,
		help: false,
		bump: 'patch',
		exactVersion: null,
	});
	assert.throws(() => parseArgs(['1.0.0', '--bump', 'patch']), /either an exact version or --bump/);
	assert.throws(() => parseArgs(['--bump', 'rc']), /Unsupported bump/);
	assert.throws(() => parseArgs(['1.0.0', '1.0.1']), /Unexpected argument/);
});

test('normalizes supported GitHub remotes', () => {
	assert.equal(
		normalizeRemoteUrl('git+https://github.com/Benjamin-Elon/trellis-studio.git'),
		'github.com/benjamin-elon/trellis-studio',
	);
	assert.equal(
		normalizeRemoteUrl('git@github.com:Benjamin-Elon/trellis-studio.git'),
		'github.com/benjamin-elon/trellis-studio',
	);
	assert.equal(isExpectedRemote('https://github.com/Benjamin-Elon/trellis-studio.git'), true);
	assert.equal(isExpectedRemote('https://github.com/jgraph/drawio-desktop.git'), false);
});

test('resolves npm through cmd.exe on Windows', () => {
	assert.deepEqual(
		resolveCommand('npm', ['ci'], 'win32', { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }),
		{
			command: 'C:\\Windows\\System32\\cmd.exe',
			args: ['/d', '/s', '/c', 'npm', 'ci'],
			displayCommand: 'npm ci',
			resolvedCommand: 'C:\\Windows\\System32\\cmd.exe /d /s /c npm ci',
			windowsNpm: true,
		},
	);
});

test('keeps non-npm commands direct', () => {
	assert.deepEqual(resolveCommand('git', ['status', '--porcelain'], 'win32', {}), {
		command: 'git',
		args: ['status', '--porcelain'],
		displayCommand: 'git status --porcelain',
		resolvedCommand: 'git status --porcelain',
		windowsNpm: false,
	});
});

test('formats explicit command failures', () => {
	const spawnError = new Error('spawnSync npm.cmd EINVAL');
	spawnError.code = 'EINVAL';
	const message = formatCommandFailure({
		command: 'npm',
		args: ['ci'],
		cwd: 'C:\\repo\\drawio-desktop',
		resolved: resolveCommand('npm', ['ci'], 'win32', { ComSpec: 'cmd.exe' }),
		result: {
			error: spawnError,
			status: null,
			signal: null,
			stdout: '',
			stderr: '',
		},
		captured: true,
	});

	assert.match(message, /Command failed: npm ci/);
	assert.match(message, /cwd: C:\\repo\\drawio-desktop/);
	assert.match(message, /resolved: cmd\.exe \/d \/s \/c npm ci/);
	assert.match(message, /spawn error: EINVAL spawnSync npm\.cmd EINVAL/);
	assert.match(message, /hint: npm must be run through cmd\.exe on Windows\./);
});

test('formats captured stderr before stdout', () => {
	const message = formatCommandFailure({
		command: 'git',
		args: ['status', '--porcelain'],
		cwd: '/repo',
		resolved: resolveCommand('git', ['status', '--porcelain'], 'linux', {}),
		result: {
			error: null,
			status: 128,
			signal: null,
			stdout: 'stdout details',
			stderr: 'stderr details',
		},
		captured: true,
	});

	assert.match(message, /exit status: 128/);
	assert.match(message, /stderr:\nstderr details/);
	assert.doesNotMatch(message, /stdout:\nstdout details/);
});

test('does not write package version when install fails', async () => {
	const installError = new Error('install failed');
	const harness = createReleaseHarness({
		commandFailures: {
			'npm ci': installError,
		},
	});

	await assert.rejects(
		() => runReleasePrepare(['--bump=patch'], harness.operations),
		/install failed/,
	);

	assert.equal(harness.events.some((event) => event.startsWith('writePackageVersion:')), false);
	assert.equal(harness.events.some((event) => event.startsWith('runCommand:npm test:')), false);
});

test('a dry run verifies the install without version writes or git operations', async () => {
	const { events, commands, operations } = createReleaseHarness();
	await runReleasePrepare(['--dry-run', '--bump', 'patch'], operations);
	assert.deepEqual(commands, ['npm ci', 'npm run electron:install', 'npm test']);
	assert.ok(!events.some(e => e.startsWith('writePackageVersion:')));
});

test('release preparation stops if Electron installation fails', async () => {
	const { events, operations } = createReleaseHarness({
		commandFailures: { 'npm run electron:install': new Error('download failed') },
	});
	await assert.rejects(runReleasePrepare(['1.2.4'], operations), /download failed/);
	assert.ok(!events.some(e => /writePackageVersion|runCommand:(npm test|git)/.test(e)));
});

test('a change during verification stops the release before writing either version file', async () => {
	const { events, commands, operations } = createReleaseHarness();
	operations.requireCleanWorktree = () => {
		if (commands.includes('npm test')) throw new Error('dirty worktree');
	};
	await assert.rejects(runReleasePrepare(['1.2.4'], operations), /dirty worktree/);
	assert.ok(!events.some(e => /writePackageVersion|runCommand:git/.test(e)));
});

test('release validation rejects stale or missing lockfile versions', () => {
	const current = { version: '1.2.3' };
	for (const lock of [{ ...current }, { ...current, packages: { '': { version: '0.0.0' } } },
		{ version: '0.0.0', packages: { '': current } }]) {
		assert.throws(() => validateLockVersion(lock, current.version), /package-lock.json/);
	}
});

async function createReleaseFiles(t) {
	const { operations, commands } = createReleaseHarness();
	const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-release-'));
	t.after(() => fs.rm(appDir, { recursive: true, force: true }));
	const packageJsonPath = path.join(appDir, 'package.json');
	const lockPath = path.join(appDir, 'package-lock.json');
	const pkg = { name: 'app', version: '1.2.3', dependencies: { dep: '^1.0.0' } };
	const lock = { version: pkg.version, packages: { '': { ...pkg }, 'node_modules/dep': { version: '1.2.3', integrity: 'unchanged' } } };
	await fs.writeFile(packageJsonPath, JSON.stringify(pkg));
	await fs.writeFile(lockPath, JSON.stringify(lock));
	const paths = { appDir, packageJsonPath, lockPath, repoRoot: path.dirname(appDir) };
	operations.resolvePaths = () => paths;
	delete operations.readPackage;
	delete operations.writePackageVersion;
	return { paths, pkg, lock, operations, commands };
}

test('updates both lockfile root versions without changing dependency versions', async t => {
	const { paths, pkg, lock, operations } = await createReleaseFiles(t);
	await runReleasePrepare(['1.2.4-rc.1'], operations);
	pkg.version = lock.version = lock.packages[''].version = '1.2.4-rc.1';
	assert.deepEqual(JSON.parse(await fs.readFile(paths.packageJsonPath, 'utf8')), pkg);
	assert.deepEqual(JSON.parse(await fs.readFile(paths.lockPath, 'utf8')), lock);
});

test('a failed lockfile write restores the original manifest and never stages files', async t => {
	const { paths, pkg, lock, operations, commands } = await createReleaseFiles(t);
	const { lockPath } = paths;
	operations.requireCleanWorktree = () => {
		if (commands.includes('npm test')) paths.lockPath = path.join(paths.appDir, 'missing.json');
	};
	await assert.rejects(runReleasePrepare(['1.2.4'], operations), { code: 'ENOENT' });
	assert.equal(await fs.readFile(paths.packageJsonPath, 'utf8'), JSON.stringify(pkg));
	assert.equal(await fs.readFile(lockPath, 'utf8'), JSON.stringify(lock));
	assert.ok(!commands.some(command => command.startsWith('git ')));
});

test('does not write package version when tests fail', async () => {
	const testError = new Error('tests failed');
	const harness = createReleaseHarness({
		commandFailures: {
			'npm test': testError,
		},
	});

	await assert.rejects(
		() => runReleasePrepare(['--bump=patch'], harness.operations),
		/tests failed/,
	);

	assert(
		findEventIndex(harness.events, 'runCommand:npm ci:') <
			findEventIndex(harness.events, 'runCommand:npm test:'),
	);
	assert.equal(harness.events.some((event) => event.startsWith('writePackageVersion:')), false);
});

test('writes package version only after install and tests pass', async () => {
	const harness = createReleaseHarness();

	await runReleasePrepare(['--bump=patch'], harness.operations);

	const installIndex = findEventIndex(harness.events, 'runCommand:npm ci:');
	const electronIndex = findEventIndex(harness.events, 'runCommand:npm run electron:install:');
	const testIndex = findEventIndex(harness.events, 'runCommand:npm test:');
	const writeIndex = findEventIndex(harness.events, 'writePackageVersion:C:\\repo\\drawio-desktop\\package.json:1.2.4');
	const packageChangedIndex = findEventIndex(harness.events, 'requireOnlyReleaseFilesChanged:C:\\repo');
	const addIndex = findEventIndex(harness.events, 'runCommand:git add -- drawio-desktop/package.json drawio-desktop/package-lock.json:');
	const commitIndex = findEventIndex(harness.events, 'runCommand:git commit -m Release v1.2.4:');
	const tagIndex = findEventIndex(harness.events, 'runCommand:git tag -a v1.2.4 -m TrellisOS 1.2.4:'); // CHANGE: TrellisOS branding.
	const branchPushIndex = findEventIndex(harness.events, 'runCommand:git push origin HEAD:main:');
	const tagPushIndex = findEventIndex(harness.events, 'runCommand:git push origin v1.2.4:');

	assert(installIndex < electronIndex && electronIndex < testIndex);
	assert(testIndex < writeIndex); // CHANGE: codifies that version increments only after successful validation.
	assert(writeIndex < packageChangedIndex);
	assert(packageChangedIndex < addIndex);
	assert(addIndex < commitIndex);
	assert(commitIndex < tagIndex);
	assert(tagIndex < branchPushIndex);
	assert(branchPushIndex < tagPushIndex);
});
