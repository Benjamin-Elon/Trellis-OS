const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { AppInfo } = require('app-builder-lib/out/appInfo'); // CHANGE: verify builder-derived launch names and public labels.
const { getWindowsInstallationDirName } = require('app-builder-lib/out/targets/targetUtil'); // CHANGE: guard the existing installer directory.

const projectRoot = path.resolve(__dirname, '..');

function readBuilderConfig(fileName) {
	return JSON.parse(fs.readFileSync(path.join(projectRoot, fileName), 'utf8'));
}

function getBuilderConfigNames() {
	return fs
		.readdirSync(projectRoot)
		.filter((fileName) => /^electron-builder.*\.json$/.test(fileName))
		.sort();
}

test('Electron Builder configs rebuild native modules for the packaged Electron runtime', () => {
	for (const fileName of getBuilderConfigNames()) {
		const config = readBuilderConfig(fileName);

		// Trellis uses better-sqlite3 from the packaged Electron app, so release builds must not ship Node-built binaries.
		assert.equal(config.npmRebuild, true, `${fileName} must keep npmRebuild enabled`);
	}
});

test('Windows installers offer to run Trellis after installation finishes', () => {
	const windowsConfigs = [
		'electron-builder-win.json',
		'electron-builder-win32.json',
		'electron-builder-win-arm64.json',
	];

	for (const fileName of windowsConfigs) {
		const config = readBuilderConfig(fileName);

		// Trellis release: NSIS finish pages should offer the checked Run TrellisOS option. // CHANGE: TrellisOS branding.
		assert.equal(config.nsis?.runAfterFinish, true, `${fileName} NSIS must run after finish`);
	}

	const winConfig = readBuilderConfig('electron-builder-win.json');

	// Trellis release: the x64 MSI also supports electron-builder's finish-page run option.
	assert.equal(winConfig.msi?.runAfterFinish, true, 'electron-builder-win.json MSI must run after finish');
});

test('Electron Builder configs expose TrellisOS labels while preserving compatibility IDs', () => { // CHANGE: TrellisOS branding.
	for (const fileName of getBuilderConfigNames()) {
		const config = readBuilderConfig(fileName);
		const diagramAssociation = config.fileAssociations?.find((association) => association.ext === 'drawio'); // CHANGE

		assert.equal(config.appId, 'com.benjaminelon.trellisfordrawio', `${fileName} appId must remain compatible`);
		assert.equal(diagramAssociation?.name, 'TrellisOS Diagram', `${fileName} diagram association name must be branded`); // CHANGE
		assert.equal(diagramAssociation?.description, 'TrellisOS Diagram', `${fileName} diagram association description must be branded`); // CHANGE
		assert.equal(diagramAssociation?.mimeType, 'application/vnd.jgraph.mxfile', `${fileName} diagram MIME type must remain compatible`); // CHANGE
	}

	assert.equal(readBuilderConfig('electron-builder-appx.json').appx.identityName, 'draw.io.draw.ioDiagrams');
	assert.equal(readBuilderConfig('electron-builder-linux-mac.json').linux.executableName, 'trellis-studio');
	assert.equal(readBuilderConfig('electron-builder-snap.json').linux.executableName, 'trellis-studio');
});

test('Windows NSIS drawio file associations use the Trellis document icon', () => {
	const windowsConfigs = [
		'electron-builder-win.json',
		'electron-builder-win32.json',
		'electron-builder-win-arm64.json',
	];

	for (const fileName of windowsConfigs) {
		const config = readBuilderConfig(fileName);
		const diagramAssociation = config.fileAssociations?.find((association) => association.ext === 'drawio'); // CHANGE

		assert.equal(diagramAssociation?.icon, 'icon.ico', `${fileName} drawio association must use the Trellis icon`); // CHANGE
	}
});

test('Windows installer configurations register Trellis invitation files', () => { // NEW
    for (const name of ['win', 'win32', 'win-arm64', 'appx']) { // NEW
        const config = readBuilderConfig('electron-builder-' + name + '.json'); // NEW
        assert.equal(config.fileAssociations.find(item => item.ext === 'trellis-invite')?.name, 'Trellis Garden Invitation'); // NEW
        if (config.nsis) assert.equal(config.nsis.perMachine, true); // NEW
    } // NEW
}); // NEW

test('Linux invitation metadata generates a MIME glob and desktop file-open handler', async t => { // NEW: exercise the installed builder without creating a release artifact.
    const os = require('node:os'); // NEW
    const { LinuxPackager } = require('app-builder-lib'); // NEW: initialize the builder through its public entry point.
    const { LinuxTargetHelper } = require('app-builder-lib/out/targets/LinuxTargetHelper'); // NEW
    const { DOMParser } = require('@xmldom/xmldom'); // NEW
    const config = readBuilderConfig('electron-builder-linux-mac.json'); // NEW
    const metadata = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')); // NEW
    const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'trellis-linux-association-')); // NEW
    t.after(() => fs.promises.rm(directory, { recursive: true, force: true })); // NEW: remove only this test's newly allocated directory.
    const info = { metadata, config, tempDirManager: { getTempFile: ({ suffix }) => Promise.resolve(path.join(directory, 'trellis' + suffix)) } }; // NEW
    const packager = new LinuxPackager({ ...info, appInfo: new AppInfo(info) }); // NEW
    const invitation = packager.fileAssociations.find(item => item.ext === 'trellis-invite'); // NEW
    assert.deepEqual(invitation, readBuilderConfig('electron-builder-win.json').fileAssociations.find(item => item.ext === 'trellis-invite')); // NEW: reuse the existing invitation contract across platforms.
    const helper = new LinuxTargetHelper(packager); // NEW
    const xml = new DOMParser().parseFromString(await fs.promises.readFile(await helper.mimeTypeFiles, 'utf8'), 'application/xml'); // NEW
    const mime = Array.from(xml.getElementsByTagName('mime-type')).find(item => item.getAttribute('type') === 'application/vnd.trellis.invitation'); // NEW
    assert.ok(mime, 'generated MIME database must register invitations'); // NEW
    assert.equal(mime.getElementsByTagName('glob')[0].getAttribute('pattern'), '*.trellis-invite'); // NEW
    const desktop = await helper.computeDesktopEntry(config.linux); // NEW
    const mimeTypes = desktop.match(/^MimeType=(.*)$/m)?.[1].split(';'); // NEW
    for (const type of ['application/vnd.trellis.invitation', 'application/vnd.jgraph.mxfile', 'application/vnd.visio']) assert.ok(mimeTypes?.includes(type), 'desktop handler missing ' + type); // NEW
    assert.equal(desktop.match(/^Exec=(.*)$/m)?.[1], '/opt/TrellisOS/trellis-studio %U'); // CHANGE: the TrellisOS directory needs no shell quotes; keep invitation arguments and the executable stable.
    const AppImageTarget = require('app-builder-lib/out/targets/AppImageTarget').default; // NEW: the AppImage target has its own launcher defaults, independently of the deb desktop entry.
    const appImage = new AppImageTarget('AppImage', packager, helper, directory); // NEW
    const appImageEntry = await appImage.desktopEntry.value; // NEW
    assert.match(appImageEntry, /^Exec=AppRun --enable-sandbox %U$/m); assert.doesNotMatch(appImageEntry, /--no-sandbox/); // NEW
}); // NEW

test('Linux release tests install and use a virtual display with a private session bus', () => { // NEW: parse YAML so misplaced steps or malformed workflow edits fail locally.
    const workflow = require('js-yaml').load(fs.readFileSync(path.join(projectRoot, '../.github/workflows/release.yml'), 'utf8')); // NEW
    const job = workflow.jobs.test, steps = job.steps; // NEW
    const validation = workflow.jobs.validate.steps.find(step => step.id === 'package').run;
    assert.match(validation, /package-lock\.json/);
    assert.match(validation, /validateLockVersion\(lock, process\.argv\[1\]\)/);
    for (const releaseJob of [job, workflow.jobs.build]) {
        assert.match(releaseJob.steps.find(step => step.name === 'Install dependencies').run, /^npm ci\s+npm run electron:install\s*$/);
    }
    assert.ok(workflow.jobs.build.steps.some(step => step.run === 'npm run syncthing:prepare -- --all'));
    for (const target of workflow.jobs.build.strategy.matrix.include) assert.match(target.command, /^npm run release-/);
    assert.equal(job['runs-on'], 'ubuntu-latest'); // NEW
    const testIndex = steps.findIndex(step => step.name === 'Run tests'); // NEW
    const setupIndex = steps.findIndex(step => /apt-get install/.test(step.run) && ['xvfb', 'xauth', 'dbus-daemon'].every(name => new RegExp('\\b' + name + '\\b').test(step.run))); // NEW
    assert.ok(setupIndex >= 0 && setupIndex < testIndex, 'display and DBus tools must be installed before tests'); // NEW
    assert.equal(steps[testIndex]['working-directory'], 'drawio-desktop'); // NEW
    assert.match(steps[testIndex].run, /^dbus-run-session -- xvfb-run --auto-servernum --server-args="-screen 0 1920x1080x24 -nolisten tcp" npm test(?:\s*#.*)?$/); // NEW: keep the full suite inside both process-owned services.
    assert.doesNotMatch(steps[testIndex].run, /--no-sandbox|\|\||continue-on-error/); // NEW: preserve sandboxing and failing child exit status.
    assert.notEqual(steps[testIndex]['continue-on-error'], true); // NEW
    const qualification = require('js-yaml').load(fs.readFileSync(path.join(projectRoot, '../.github/workflows/linux-qualification.yml'), 'utf8')); // NEW
    assert.deepEqual(qualification.on, { push: { branches: ['codex/linux-qualification-*'] } }); // NEW: qualification pushes must never trigger a release tag.
    assert.deepEqual(qualification.permissions, { contents: 'read' }); // NEW
    const jobConfig = qualification.jobs.check; // NEW
    assert.ok(jobConfig.steps.some(step => step.run?.includes('npm exec --offline -- electron-builder install-app-deps')));
    assert.equal(jobConfig['timeout-minutes'], 30); assert.equal(jobConfig.strategy['fail-fast'], false); // NEW
    assert.deepEqual(jobConfig.strategy.matrix, { os: ['ubuntu-24.04', 'ubuntu-26.04'], group: ['focused', 'invitation'] }); // NEW
    assert.doesNotMatch(jobConfig.steps.map(step => step.run || '').join('\n'), /--no-sandbox|--publish|release:prepare|gh release|git tag|npm test(?:\s|$)/); // NEW: run only the selected checks and dependency rebuilding.
    const evidence = jobConfig.steps.find(step => step.uses === 'actions/upload-artifact@v4'); // NEW
    assert.equal(evidence.if, 'always()'); assert.equal(evidence.with['retention-days'], 14); // NEW
    const packages = require('js-yaml').load(fs.readFileSync(path.join(projectRoot, '../.github/workflows/linux-package-qualification.yml'), 'utf8')); // NEW
    assert.deepEqual(packages.permissions, { contents: 'read' }); assert.deepEqual(packages.on, { push: { branches: ['codex/linux-packages-*'] } }); // NEW
    assert.deepEqual(packages.jobs.runtime.strategy.matrix, { os: ['ubuntu-24.04', 'ubuntu-26.04'], format: ['AppImage', 'deb'] }); // NEW
    const build = packages.jobs.build.steps.find(step => step.name === 'Build AppImage and deb without publishing').run; // NEW
    assert.match(build, /^npm exec --offline -- electron-builder /);
    assert.match(build, /--linux AppImage deb --x64 --publish never/); assert.doesNotMatch(build, /release-linux|--publish always/); // NEW
}); // NEW

test('release packaging never injects mail credentials', () => { // CHANGE
    const workflow = fs.readFileSync(path.join(projectRoot, '../.github/workflows/release.yml'), 'utf8');
    assert.doesNotMatch(workflow, /trellisGmailOAuth|GOOGLE_DESKTOP_CLIENT|SMTP_/);
    assert.ok(workflow.includes('matrix.command'));
});

test('TrellisOS display names preserve existing launch and installer paths', () => { // CHANGE
    const metadata = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')); // CHANGE
    assert.equal(metadata.name, 'trellis-studio'); // CHANGE: internal package identity stays stable.
    assert.equal(metadata.productName, 'TrellisOS'); // CHANGE
    assert.equal(metadata.repository.url, 'git+https://github.com/Benjamin-Elon/trellis-studio.git'); // CHANGE
    for (const fileName of getBuilderConfigNames()) { // CHANGE
        const config = readBuilderConfig(fileName); // CHANGE
        assert.equal(config.executableName, 'Trellis Studio', `${fileName} must pin the legacy executable/bundle basename`); // CHANGE
        for (const platform of ['win', 'mac', 'linux']) { // CHANGE
            if (platform === 'linux' && !config.linux) continue; // CHANGE
            const appInfo = new AppInfo({ metadata, config }, undefined, config[platform]); // CHANGE
            assert.equal(appInfo.productName, 'TrellisOS', `${fileName} ${platform} public name`); // CHANGE
            assert.equal(appInfo.productFilename, platform === 'linux' ? 'trellis-studio' : 'Trellis Studio', `${fileName} ${platform} launch basename`); // CHANGE
            if (platform === 'win') assert.equal(getWindowsInstallationDirName(appInfo, true), 'Trellis Studio', `${fileName} installer directory`); // CHANGE
        } // CHANGE
    } // CHANGE
}); // CHANGE

test('desktop packages include user guides and notices while excluding internal audit material', () => {
    for (const file of getBuilderConfigNames()) {
        const { files } = readBuilderConfig(file);
        for (const name of ['LICENSE', 'LICENSES.md', 'PERMISSIONS.md', 'SERVICES.md', 'drawio/LICENSE', 'docs/garden-quickstart.md']) {
            assert.ok(files.includes(name), file + ' must include ' + name);
        }
        for (const name of files.filter(item => typeof item === 'string' && item.startsWith('docs/'))) {
            assert.match(name, /^docs\/(?:garden-quickstart|garden-projects-library|canvas-scheduling|task-recipes)\.md$/, file);
            assert.ok(fs.existsSync(path.join(projectRoot, name)));
        }
    }
});
