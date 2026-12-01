/** Produce the companion integration bundle for every real AppImage build, including unpublished candidates. */ // NEW
const path = require('node:path'); // NEW
const { execFileSync } = require('node:child_process'); // NEW
module.exports = async function bundleAppImageIntegration(context) { // NEW
    if (!context.artifactPaths.some(filename => filename.endsWith('.AppImage'))) return []; // NEW: shared macOS/deb builds do not gain unrelated artifacts.
    const destination = path.join(context.outDir, 'trellis-os-appimage-integration.tar.gz'); // NEW
    execFileSync('tar', ['-czf', destination, '-C', path.join(__dirname, 'appimage'), 'install.sh', 'trellis-os-appimage.profile', 'README.txt'], { windowsHide: true }); // NEW
    return [destination]; // NEW: electron-builder can publish this alongside the image only when its caller explicitly enables publishing.
}; // NEW
