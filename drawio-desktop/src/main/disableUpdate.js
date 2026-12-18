export function disableUpdate(version, platform = process.platform)
{
	// macOS packages have no publisher identity. Use the Releases link instead.
	return platform === 'darwin' || /-rc\.\d+$/.test(version);
}
