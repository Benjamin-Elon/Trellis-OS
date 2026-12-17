export function disableUpdate(version)
{
	return /-rc\.\d+$/.test(version);
}