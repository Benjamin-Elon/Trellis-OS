/**
 * Copyright (c) 2020-2025, JGraph Holdings Ltd
 * Copyright (c) 2020-2025, draw.io AG
 */
/**
 * Main
 */
if (window.TrellisStartupSplash) window.TrellisStartupSplash.init(); // NEW: start after loading markup exists, using an external script permitted by desktop CSP.
if (typeof AJS === 'undefined') // conf insists on pulling in this file into batch.js for atlas-debug
{
	if (urlParams['dev'] != '1' && typeof document.createElement('canvas').getContext === "function")
	{
		window.addEventListener('load', function()
		{
			mxWinLoaded = true;
			checkAllLoaded();
		});
	}
	else
	{
		App.main();
	}
}
