/**
 * TrellisOS splash presentation. CHANGE: TrellisOS branding.
 *
 * The licensing state machine remains in Draw.io's SplashDialog. This module
 * adds Trellis-owned structure, styling hooks, background loading, and
 * accessibility behavior after the application classes have loaded.
 */
/** Own only the initial loading screen; licensing and authentication continue independently underneath. */ // NEW
(function(root) { // NEW
	var state = null; // NEW
	var inputEvents = ['keydown', 'keypress', 'keyup', 'pointerdown', 'mousedown', 'click', 'dblclick']; // NEW

	/** Make covered body children inert without overwriting an existing owner's inert state. */ // NEW
	function protectChildren() { // NEW
		Array.prototype.forEach.call(document.body.children, function(element) { // NEW
			if (element === state.info || /^(SCRIPT|STYLE|LINK)$/.test(element.tagName) || element.hasAttribute('inert')) return; // NEW
			if (element.contains(document.activeElement)) state.focusTarget = document.activeElement; // NEW
			state.protected.push(element); element.setAttribute('inert', ''); // NEW
		}); // NEW
	} // NEW

	/** Native inert blocks controls; capture also blocks application-wide keyboard shortcuts. */ // NEW
	function blockInput(event) { // NEW
		var keyboard = event.type.indexOf('key') === 0; // NEW
		if (keyboard || !state.info.contains(event.target)) { // NEW
			if (!keyboard && !state.info.contains(event.target)) event.preventDefault(); // NEW: browser defaults such as Refresh remain available while application shortcuts are blocked.
			event.stopImmediatePropagation(); // NEW
		} // NEW
	} // NEW

	/** Reveal only the current dialog, rather than restoring focus to an obsolete startup screen. */ // NEW
	function restoreFocus() { // NEW
		var dialogs = document.querySelectorAll('.trellis-identity-gate-panel, .geDialog'); // NEW
		var dialog = dialogs[dialogs.length - 1], target = state.focusTarget; // NEW
		if (!target || !target.isConnected || target.closest('[inert]') || (dialog && !dialog.contains(target))) { // NEW
			target = dialog ? (dialog.querySelector('[autofocus]') || dialog) : state.ui && state.ui.editor && state.ui.editor.graph && state.ui.editor.graph.container; // NEW
		} // NEW
		if (target && typeof target.focus === 'function') target.focus({ preventScroll: true }); // NEW
	} // NEW

	/** Release every presentation resource on reveal, external removal, or document navigation. */ // NEW
	function cleanup(reveal) { // NEW
		if (!state || state.closed) return; // NEW
		state.closed = true; root.clearTimeout(state.clockFallback); root.clearTimeout(state.timer); // NEW
		if (state.frame != null) root.cancelAnimationFrame(state.frame); // NEW
		state.childrenObserver.disconnect(); state.statusObserver.disconnect(); // NEW
		inputEvents.forEach(function(type) { document.removeEventListener(type, blockInput, true); }); // NEW
		root.removeEventListener('pagehide', onPageHide); root.removeEventListener('unload', onPageHide); // NEW
		document.removeEventListener('visibilitychange', onVisibilityChange); // NEW
		state.protected.forEach(function(element) { element.removeAttribute('inert'); }); state.protected = []; // NEW
		state.info.classList.remove('trellis-startup-splash'); // NEW: a back/forward-cached document must not retain an abandoned foreground layer.
		if (reveal) { state.info.remove(); restoreFocus(); } // NEW
	} // NEW

	function onPageHide() { cleanup(false); } // NEW: navigation must not retain listeners, observers or inert UI.
	function onVisibilityChange() { // NEW
		if (document.hidden) state.backgrounded = true; // NEW
		if (state.deadline == null) startClock(); else if (!document.hidden) releaseWhenReady(); // NEW: returning to a throttled tab never starts another wait.
	} // NEW

	/** The timer gates presentation only, never asset loading or application initialization. */ // NEW
	function releaseWhenReady() { // NEW
		if (!state || state.closed || !state.ready || state.failed || state.deadline == null) return; // NEW
		var remaining = state.deadline - root.performance.now(); // NEW
		if (remaining <= 0) cleanup(true); // NEW
		else if (state.timer == null) state.timer = root.setTimeout(function() { state.timer = null; releaseWhenReady(); }, remaining); // NEW
	} // NEW

	/** Allow the initial paint; hidden tabs use a bounded fallback instead of depending on frames. */ // NEW
	function startClock() { // NEW
		if (state.closed || state.deadline != null) return; // NEW
		root.clearTimeout(state.clockFallback); if (state.frame != null) root.cancelAnimationFrame(state.frame); // NEW
		state.deadline = (state.backgrounded ? state.startedAt : root.performance.now()) + 3000; releaseWhenReady(); // NEW: visible display starts now; delayed hidden-tab callbacks count already elapsed time.
	} // NEW

	function init() { // NEW
		var info = document.getElementById('geInfo'), params = root.urlParams || {}; // NEW
		if (state || !info || params.embed === '1' || params.lightbox === '1') return; // NEW
		state = { info: info, protected: [], ready: false, failed: false, closed: false, timer: null, deadline: null, startedAt: root.performance.now(), backgrounded: document.hidden }; // NEW
		info.classList.add('trellis-startup-splash'); // NEW
		protectChildren(); inputEvents.forEach(function(type) { document.addEventListener(type, blockInput, true); }); // NEW
		state.childrenObserver = new MutationObserver(function() { // NEW
			if (!info.isConnected) cleanup(false); else protectChildren(); // NEW
		}); // NEW
		state.childrenObserver.observe(document.body, { childList: true }); // NEW
		state.statusObserver = new MutationObserver(function() { // NEW
			var status = document.getElementById('geStatus'); // NEW
			if (status && !status.querySelector('img')) { state.failed = true; root.clearTimeout(state.timer); state.timer = null; } // NEW: existing error writers replace the spinner; leave their error and retry controls visible.
		}); // NEW
		var status = document.getElementById('geStatus'); // NEW
		if (status) state.statusObserver.observe(status, { childList: true, subtree: true, characterData: true }); // NEW
		root.addEventListener('pagehide', onPageHide); root.addEventListener('unload', onPageHide); // NEW
		document.addEventListener('visibilitychange', onVisibilityChange); // NEW
		state.clockFallback = root.setTimeout(startClock, 50); // NEW
		if (typeof root.requestAnimationFrame === 'function') state.frame = root.requestAnimationFrame(startClock); // NEW
	} // NEW

	/** Called at the existing geInfo handoff, including after a successful resource-load retry. */ // NEW
	function ready(info, ui) { // NEW
		if (!state || state.closed || state.info !== info) { info.remove(); return; } // NEW
		state.statusObserver.takeRecords(); state.failed = false; state.ready = true; state.ui = ui; // NEW: a successful handoff supersedes earlier resource errors.
		protectChildren(); releaseWhenReady(); // NEW
	} // NEW

	root.TrellisStartupSplash = { init: init, ready: ready }; // NEW
})(window); // NEW

(function() {
	var installed = false;
	var centeredDialogMaxWidth = 760;
	var centeredDialogMaxHeight = 760; // Fits the saved-license splash without accidental scroll.
	var centeredDialogMinWidth = 760;
	var centeredDialogMinHeight = 600;
	var preferredHorizontalMarginRatio = 0.12;
	var preferredVerticalMarginRatio = 0.08;
	var minimumHorizontalMarginRatio = 0.04;
	var minimumVerticalMarginRatio = 0.04;
	var defaultSplashBackgroundFilename = 'trellis-garden-sunrise.png';
	var splashAvatarStorageKey = 'trellis.splash.avatar.v1';
	var splashAvatarVersion = '1';
	var splashAvatarSize = 96;

	function addClass(element, className) {
		if (element == null) return;

		if (element.classList != null) {
			element.classList.add(className);
		} else {
			var currentClass = element.getAttribute('class') || '';
			if ((' ' + currentClass + ' ').indexOf(' ' + className + ' ') < 0) {
				element.setAttribute('class', currentClass + (currentClass.length > 0 ? ' ' : '') + className);
			}
		}
	}

	function removeClass(element, className) {
		if (element == null) return;

		if (element.classList != null) {
			element.classList.remove(className);
		} else {
			var currentClass = ' ' + (element.getAttribute('class') || '') + ' ';
			element.setAttribute('class', currentClass.replace(' ' + className + ' ', ' ').replace(/^\s+|\s+$/g, ''));
		}
	}

	function createIcon(documentRef, name) {
		var svg = documentRef.createElementNS('http://www.w3.org/2000/svg', 'svg');
		var paths = {
			plus: ['M12 5v14', 'M5 12h14'], // NEW: decorative add-photo badge reuses the shared SVG mechanics.
			create: ['M6 3h8l5 5v13H6z', 'M14 3v5h5', 'M12.5 11v6', 'M9.5 14h6'],
			open: ['M3 7h7l2 2h9v10H3z', 'M3 7V5h7l2 2'],
			support: ['M12 21s-7-4.6-7-10a4 4 0 0 1 7-2.7A4 4 0 0 1 19 11c0 5.4-7 10-7 10z'],
			email: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
			phone: ['M6.5 4.5l3 3-2 2c1.2 2.5 3 4.3 5.5 5.5l2-2 3 3-1.2 2.2c-.4.8-1.2 1.2-2.1 1.1C8.8 18.9 5.1 15.2 4.2 9.3c-.1-.9.3-1.7 1.1-2.1z'],
			github: ['M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.6 1.1 1.6 1.1.9 1.6 2.4 1.1 3 .9.1-.7.4-1.1.7-1.4-2.2-.3-4.5-1.1-4.5-4.9 0-1.1.4-2 1.1-2.7-.1-.3-.5-1.3.1-2.7 0 0 .9-.3 2.8 1a9.7 9.7 0 0 1 5.2 0c1.9-1.3 2.8-1 2.8-1 .6 1.4.2 2.4.1 2.7.7.7 1.1 1.6 1.1 2.7 0 3.8-2.3 4.6-4.5 4.9.4.3.8 1 .8 2v3.2c0 .3.2.6.8.5A10 10 0 0 0 12 2z'],
			image: ['M3 3h18v18H3z', 'm3 17 6-6 4 4 3-3 5 5', 'M8 7h.01'], // NEW: neutral project-image placeholder.
			user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0']
		};

		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('aria-hidden', 'true');
		svg.setAttribute('focusable', 'false');
		addClass(svg, 'trellis-splash-icon');

		for (var i = 0; i < paths[name].length; i++) {
			var path = documentRef.createElementNS('http://www.w3.org/2000/svg', 'path');
			path.setAttribute('d', paths[name][i]);
			svg.appendChild(path);
		}

		return svg;
	}

	function prependButtonIcon(button, iconName) {
		if (button.querySelector('.trellis-splash-icon') == null) {
			button.insertBefore(createIcon(button.ownerDocument, iconName), button.firstChild);
		}
	}

	function getDirectCloseButton(container) {
		for (var i = 0; container != null && i < container.children.length; i++) {
			if ((' ' + container.children[i].className + ' ').indexOf(' geButton ') >= 0) {
				return container.children[i];
			}
		}

		return null;
	}

	function updateCloseLabel(splashDialog, outerDialog) {
		var closeButton = getDirectCloseButton(outerDialog != null ? outerDialog.container : null) || // CHANGE
			(outerDialog != null ? outerDialog.trellisSplashExitButton : null); // NEW: retain the original control for Change license.

		if (closeButton != null) {
			var isComplete = splashDialog.isTrellisLicenseWizardComplete == null ||
				splashDialog.isTrellisLicenseWizardComplete();
			outerDialog.trellisSplashExitButton = closeButton; // NEW
			if (isComplete) { closeButton.remove(); return; } // CHANGE: wizard completion also removes an already-rendered exit control.
			if (closeButton.parentNode == null) outerDialog.container.appendChild(closeButton); // NEW: incomplete licensing retains its existing exit action.
			closeButton.setAttribute('title', 'Exit TrellisOS'); // CHANGE
			closeButton.setAttribute('aria-label', 'Exit TrellisOS'); // CHANGE
		}
	}

	function getStorage() {
		try {
			return typeof window != 'undefined' && window.localStorage ? window.localStorage : null;
		} catch (e) {
			return null;
		}
	}

	function isValidAvatarDataUrl(dataUrl) {
		return typeof dataUrl == 'string' &&
			/^data:image\/(?:png|jpeg|webp);base64,/i.test(dataUrl);
	}

	function normalizeAvatarRecord(record) {
		if (record == null || record.version != splashAvatarVersion ||
			!isValidAvatarDataUrl(record.dataUrl)) {
			return null;
		}

		return {
			version: splashAvatarVersion,
			dataUrl: record.dataUrl,
			mimeType: record.mimeType || 'image/png',
			updatedAt: record.updatedAt || '', // CHANGE
			shape: record.shape, // NEW: display-only project thumbnails retain their mask.
			editing: normalizeAvatarEditing(record.editing) // NEW: older records retain their cropped thumbnail as the source.
		};
	}

	/** Reject incomplete editing metadata while leaving its saved thumbnail usable. */ // NEW
	function normalizeAvatarEditing(editing) { // NEW
		if (editing == null || !isValidAvatarDataUrl(editing.sourceDataUrl) || // NEW
			['circle', 'rounded', 'square', 'hexagon', 'landscape'].indexOf(editing.shape) < 0 || // CHANGE: project thumbnails retain wide crop metadata.
			!['zoom', 'centerX', 'centerY'].every(function(key) { return typeof editing[key] == 'number' && isFinite(editing[key]); })) return null; // NEW
		return { sourceDataUrl: editing.sourceDataUrl, shape: editing.shape, zoom: Math.max(1, Math.min(4, editing.zoom)), // NEW
			centerX: Math.max(0, Math.min(1, editing.centerX)), centerY: Math.max(0, Math.min(1, editing.centerY)) }; // NEW
	} // NEW

	function readAvatarRecord(storageKey) { // CHANGE
		if (storageKey && typeof storageKey.read === 'function') return normalizeAvatarRecord(storageKey.read()); // NEW: profile forms reuse the crop editor with a draft adapter.
		var storage = getStorage();

		if (storage == null) return null;

		try {
			return normalizeAvatarRecord(JSON.parse(storage.getItem(storageKey || splashAvatarStorageKey) || 'null')); // CHANGE
		} catch (e) {
			return null;
		}
	}

	function writeAvatarRecord(dataUrl, storageKey, editing) { // CHANGE
		var storage = getStorage();
		var record = {
			version: splashAvatarVersion,
			dataUrl: dataUrl,
			mimeType: 'image/png',
			updatedAt: new Date().toISOString(), // CHANGE
			editing: editing // NEW: commit source and crop together with their thumbnail in one storage write.
		};

		if (storageKey && typeof storageKey.write === 'function') return storageKey.write(record); // NEW
		if (storage == null) return false;

		try {
			storage.setItem(storageKey || splashAvatarStorageKey, JSON.stringify(record)); // CHANGE
			return true;
		} catch (e) {
			return false;
		}
	}

	function clearAvatarRecord(storageKey) { // CHANGE
		if (storageKey && typeof storageKey.clear === 'function') return storageKey.clear(); // NEW
		var storage = getStorage();

		if (storage == null) return false; // CHANGE

		try {
			storage.removeItem(storageKey || splashAvatarStorageKey); // CHANGE
			return true; // NEW
		} catch (e) {
			return false; // CHANGE: do not report removal when storage still contains the avatar.
		}
	}

	function isSupportedAvatarFile(file) {
		var type = file != null && file.type ? file.type.toLowerCase() : '';
		var name = file != null && file.name ? file.name : '';

		return file != null && file.size !== 0 &&
			(/image\/(?:png|jpeg|webp)/.test(type) || /\.(png|jpe?g|webp)$/i.test(name));
	}

	/** Return one source-space crop for both CSS preview and PNG export; never expose an empty edge. */ // NEW
	function avatarCrop(draft) { // NEW
		draft.zoom = Math.max(1, Math.min(4, draft.zoom)); // NEW
		var ratio = draft.aspectRatio || 1; // NEW: square avatars and rectangular covers share one crop calculation.
		var size = Math.min(draft.width, draft.height * ratio) / draft.zoom, height = size / ratio; // CHANGE // NEW
		draft.centerX = Math.max(size / draft.width / 2, Math.min(1 - size / draft.width / 2, draft.centerX)); // NEW
		draft.centerY = Math.max(height / draft.height / 2, Math.min(1 - height / draft.height / 2, draft.centerY)); // NEW
		return { x: draft.centerX * draft.width - size / 2, y: draft.centerY * draft.height - height / 2, size: size, height: height }; // NEW
	} // NEW

	/** // NEW
	 * Decorate UI photos without altering crop geometry, stored pixels or diagram image sources. // NEW
	 * The host already owns the visible mask; a separate shadowHost keeps full-image shadows outside clipping. // NEW
	 * nativeBorder recolors a specialized control's existing border; statusBorder leaves its semantic border intact. // NEW
	 * Repeated calls update shape/availability in place, and image failures remove only the decorative treatment. // NEW
	 */ // NEW
	function decoratePhotoFrame(host, { shape = 'square', hasImage = true, shadowHost = host, large = false, nativeBorder = false, statusBorder = false } = {}) { // NEW
		host.classList.add('trellis-photo-frame'); // NEW
		host.dataset.photoShape = shape; // NEW
		host.classList.toggle('trellis-photo-native-border', nativeBorder); // NEW
		host.trellisPhotoFrame = { enabled: hasImage && !statusBorder, shadowHost: shadowHost, large: large }; // NEW
		var contour = host.querySelector(':scope > .trellis-photo-contour'); // NEW
		if (shape === 'hexagon' && !contour) { // NEW
			contour = host.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg'); // NEW
			contour.classList.add('trellis-photo-contour'); contour.setAttribute('viewBox', '0 0 96 96'); contour.setAttribute('preserveAspectRatio', 'none'); // NEW
			contour.setAttribute('aria-hidden', 'true'); contour.setAttribute('focusable', 'false'); // NEW
			var polygon = host.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'polygon'); // NEW
			polygon.setAttribute('points', '24,0 72,0 96,48 72,96 24,96 0,48'); // NEW
			polygon.setAttribute('vector-effect', 'non-scaling-stroke'); contour.appendChild(polygon); host.appendChild(contour); // NEW
		} else if (shape !== 'hexagon' && contour) contour.remove(); // NEW
		function show(available) { // NEW
			var frame = host.trellisPhotoFrame, visible = frame.enabled && available; // NEW
			host.classList.toggle('trellis-photo-visible', visible); // NEW
			frame.shadowHost.classList.toggle('trellis-photo-shadow', visible && frame.large); // NEW
		} // NEW
		var image = host.querySelector(':scope > img'); // NEW
		if (image && !image.trellisPhotoFrameBound) { // NEW
			image.trellisPhotoFrameBound = true; // NEW
			image.addEventListener('load', function () { show(true); }); // NEW
			image.addEventListener('error', function () { show(false); }); // NEW
		} // NEW
		show(!image || !image.complete || image.naturalWidth > 0); // NEW
	} // NEW

	/** Render saved thumbnails without disturbing a pending, unsaved editor. */ // NEW
	function renderAvatarControl(control) { // NEW
		if (control.trellisAvatarEdit != null) return; // NEW
		var record = readAvatarRecord(control.trellisAvatarStorageKey); // NEW
		var image = control.querySelector('.trellis-avatar-image'); // NEW
		var placeholder = control.querySelector('.trellis-avatar-placeholder-icon'); // NEW
		var wrap = control.parentNode; // NEW
		wrap.querySelector('.trellis-avatar-add').hidden = record != null; // NEW: show the add cue only for an empty photo tile.
		wrap.querySelector('.trellis-avatar-remove').hidden = record == null || control.trellisAvatarOptions.allowRemove === false || control.trellisAvatarOptions.canRemove?.() === false; // CHANGE // NEW
		wrap.querySelector('.trellis-avatar-edit').hidden = record == null; // NEW
		wrap.querySelector('.trellis-avatar-more').hidden = record == null; // NEW: saved photos hint at actions without displaying the buttons at rest.
		control.dataset.shape = record?.editing?.shape || record?.shape || control.trellisAvatarOptions.defaultShape || 'rounded'; // CHANGE // NEW
		control.classList.toggle('trellis-avatar-has-image', record != null); // NEW
		if (control.trellisAvatarOptions.shapeFormats) wrap.style.aspectRatio = avatarFormat(control, control.dataset.shape).aspectRatio; // CHANGE: saved and draft frames share the selected format.
		if (record != null) { // NEW
			if (image == null) { // NEW
				image = control.ownerDocument.createElement('img'); // NEW
				image.className = 'trellis-avatar-image'; // NEW
				image.alt = ''; // NEW
				image.draggable = false; // NEW
				control.appendChild(image); // NEW
			} // NEW
			image.style.cssText = ''; // NEW
			image.src = record.dataUrl; // NEW
		} else if (image != null) { // NEW
			image.remove(); // NEW
		} // NEW
		placeholder.style.display = record != null ? 'none' : ''; // CHANGE: the placeholder is SVG, whose hidden property is not portable.
		decoratePhotoFrame(control, { shape: control.dataset.shape, hasImage: record != null, large: control.trellisAvatarOptions.aspectRatio > 1, shadowHost: wrap }); // NEW
		control.setAttribute('aria-label', control.trellisAvatarOptions.label ? (record ? 'Change ' : 'Add ') + control.trellisAvatarOptions.label : record != null ? 'Change avatar' : 'Add profile photo'); // CHANGE // CHANGE: describe the empty tile's action explicitly.
		control.title = control.getAttribute('aria-label'); // NEW
	} // NEW

	/** Report failures inline, leaving the saved record and any usable draft intact. */ // NEW
	function avatarError(control, message) { // NEW
		if (message && control.trellisAvatarOptions.label) message = message.replace(/\bavatar\b/g, control.trellisAvatarOptions.label); // NEW: project surfaces keep errors consistent with their image labels.
		var error = control.trellisAvatarError; // CHANGE
		if (message) (control.trellisAvatarEdit != null ? control.trellisAvatarEdit.panel : control.parentNode.parentNode).appendChild(error); // NEW: errors occupy their own row instead of obscuring the small photo.
		error.textContent = message; // NEW
		error.hidden = !message; // NEW
	} // NEW

	/** Resolve optional project thumbnail geometry; ordinary user photos keep their existing options. */ // CHANGE
	function avatarFormat(control, shape) { // CHANGE
		return control.trellisAvatarOptions.shapeFormats?.[shape] || control.trellisAvatarOptions; // CHANGE
	} // CHANGE

	/** Keep the mask, crop and accessible state in step after every adjustment. */ // CHANGE
	function updateAvatarDraft(control) { // NEW
		var draft = control.trellisAvatarEdit; // NEW
		if (draft == null) return; // NEW
		var format = avatarFormat(control, draft.shape); // CHANGE
		draft.aspectRatio = format.aspectRatio || 1; // CHANGE
		if (control.trellisAvatarOptions.shapeFormats) control.parentNode.style.aspectRatio = draft.aspectRatio; // CHANGE
		draft.panel.querySelectorAll('button').forEach(function(button) { button.disabled = !!draft.saving; }); // CHANGE: pending saves cannot change or cancel their own crop.
		control.trellisAvatarOptions.renderDraft?.(control, draft, { chooseImage: () => openAvatarPicker(control), update: () => updateAvatarDraft(control) }); // NEW: owning surfaces may add controls without changing the default photo editor.
		draft.panel.querySelector('[data-avatar-action=save]').disabled = draft.loading || draft.image == null || !!draft.saving; // CHANGE // NEW
		control.setAttribute('aria-busy', draft.loading || draft.saving ? 'true' : 'false'); // CHANGE
		control.classList.toggle('trellis-avatar-ready', !draft.loading && draft.image != null); // NEW: advertise repositioning only when a decoded draft accepts pointer input.
		if (draft.image == null) return; // NEW
		var crop = avatarCrop(draft); // NEW
		var image = control.querySelector('.trellis-avatar-image'); // NEW
		if (image == null) { // NEW
			image = control.ownerDocument.createElement('img'); // NEW
			image.className = 'trellis-avatar-image'; // NEW
			image.alt = ''; // NEW
			image.draggable = false; // NEW
			control.appendChild(image); // NEW
		} // NEW
		if (image.getAttribute('src') != draft.sourceDataUrl) image.src = draft.sourceDataUrl; // NEW
		image.style.width = draft.width / crop.size * 100 + '%'; // NEW
		image.style.height = draft.height / crop.height * 100 + '%'; // NEW
		image.style.left = -crop.x / crop.size * 100 + '%'; // NEW
		image.style.top = -crop.y / crop.height * 100 + '%'; // NEW
		var guideImage = draft.guide.querySelector('img'); // NEW: share the exact source and geometry with the opaque crop, including after replacement.
		if (guideImage.getAttribute('src') != draft.sourceDataUrl) guideImage.src = draft.sourceDataUrl; // NEW
		guideImage.style.cssText = image.style.cssText; // NEW
		draft.guide.hidden = false; // NEW: no guide is visible until a source has decoded successfully.
		control.dataset.shape = draft.shape; // NEW
		addClass(control, 'trellis-avatar-has-image'); // NEW
		decoratePhotoFrame(control, { shape: draft.shape, large: draft.aspectRatio > 1, shadowHost: control.parentNode }); // CHANGE
		control.querySelector('.trellis-avatar-placeholder-icon').style.display = 'none'; // CHANGE
		var shapes = draft.panel.querySelectorAll('[data-avatar-shape]'); // NEW
		for (var i = 0; i < shapes.length; i++) shapes[i].setAttribute('aria-pressed', shapes[i].dataset.avatarShape == draft.shape ? 'true' : 'false'); // NEW
	} // NEW

	/** Cancel pending reads and release capture/listeners before restoring the stored thumbnail. */ // NEW
	function finishAvatarEditing(control, restoreFocus) { // NEW
		var draft = control.trellisAvatarEdit; // NEW
		control.trellisAvatarRequest = (control.trellisAvatarRequest || 0) + 1; // NEW
		if (draft == null) return; // NEW
		if (draft.stopDrag != null) draft.stopDrag(); // NEW
		draft.observer.disconnect(); // NEW
		removeClass(control, 'trellis-avatar-ready'); // NEW: saved thumbnails return to their ordinary image-picker cursor.
		control.ownerDocument.removeEventListener('keydown', draft.onEscape, true); // CHANGE
		draft.guide.remove(); // NEW: the source overflow is an editing aid and never belongs to the saved view.
		draft.panel.remove(); // NEW
		control.trellisAvatarEdit = null; // NEW
		removeClass(control.parentNode, 'trellis-avatar-editing'); // NEW
		control.removeAttribute('aria-busy'); // NEW
		renderAvatarControl(control); // NEW
		avatarError(control, ''); // NEW
		if (restoreFocus && control.isConnected) { // CHANGE
			var edit = control.parentNode.querySelector('.trellis-avatar-edit'); // NEW
			(edit.hidden ? control : edit).focus(); // NEW
		} // NEW
	} // NEW

	/** Save the same crop shown in the frame; the shape is applied by CSS to either source or thumbnail. */ // NEW
	async function saveAvatarDraft(control) { // CHANGE: identity persistence may cross the native bridge.
		var draft = control.trellisAvatarEdit; // NEW
		if (draft == null || draft.loading || draft.saving || draft.image == null || !control.isConnected) return false; // CHANGE
		draft.saving = true; // NEW: repeated clicks cannot publish overlapping photo saves.
		draft.stopDrag?.(); updateAvatarDraft(control); // CHANGE: lock all shared controls before awaiting persistence.
		try { // NEW
			var crop = avatarCrop(draft); // NEW
			var canvas = control.ownerDocument.createElement('canvas'); // NEW
			var format = avatarFormat(control, draft.shape); // CHANGE
			canvas.width = format.exportWidth || splashAvatarSize; canvas.height = format.exportHeight || splashAvatarSize; // CHANGE
			var context = canvas.getContext('2d'); // NEW
			context.drawImage(draft.image, crop.x, crop.y, crop.size, crop.height, 0, 0, canvas.width, canvas.height); // NEW
			var editing = { sourceDataUrl: draft.sourceDataUrl, centerX: draft.centerX, centerY: draft.centerY, zoom: draft.zoom, shape: draft.shape }; // NEW
			control.setAttribute('aria-busy', 'true'); // NEW
			var saved = writeAvatarRecord(canvas.toDataURL('image/png'), control.trellisAvatarStorageKey, editing); if (saved && typeof saved.then === 'function') saved = await saved; // CHANGE
			if (!saved) { // CHANGE
				avatarError(control, 'Could not save the avatar on this device. Try again or cancel.'); // NEW
				return false; // CHANGE
			} // NEW
			if (control.trellisAvatarEdit !== draft || !control.isConnected) return false; // CHANGE: an identity switch retires the editor.
			finishAvatarEditing(control, true); // NEW
			return true; // CHANGE: navigation resumes only after the accepted crop is saved.
		} catch (e) { // NEW
			avatarError(control, control.trellisAvatarOptions.label && e.message ? e.message : 'Could not save that avatar image. Try again or cancel.'); // CHANGE // NEW
			return false; // CHANGE
		} finally { draft.saving = false; if (control.trellisAvatarEdit === draft) updateAvatarDraft(control); } // CHANGE
	} // NEW

	/** Create a single draft, with local controls and lifecycle cleanup owned by its avatar. */ // NEW
	function beginAvatarEditing(control) { // NEW
		if (control.trellisAvatarEdit != null) return control.trellisAvatarEdit; // NEW
		var documentRef = control.ownerDocument; // NEW
		var wrap = control.parentNode; // NEW
		var panel = documentRef.createElement('div'); // NEW
		panel.className = 'trellis-avatar-editor'; // NEW
		panel.setAttribute('role', 'group'); // NEW
		panel.setAttribute('aria-label', control.trellisAvatarOptions.label ? 'Edit ' + control.trellisAvatarOptions.label : 'Edit photo'); // CHANGE // NEW
		panel.innerHTML = '<div class="trellis-avatar-editor-heading"><strong>Edit photo</strong><span>Unsaved changes</span></div>' + // NEW
			'<p>Drag photo to reposition \u00b7 Drag corners to resize</p>' + // CHANGE: name the draggable content explicitly beside the preview.
			'<div class="trellis-avatar-shapes" role="group" aria-label="Photo shape"></div>' + // NEW
			'<div class="trellis-avatar-editor-actions"><button type="button" data-avatar-action="cancel">Cancel</button><button type="button" data-avatar-action="save">Save</button></div>'; // CHANGE: crop composition uses the photo and its corner handles.
		panel.querySelector('.trellis-avatar-shapes').hidden = control.trellisAvatarOptions.shapes?.length === 0; // NEW
		panel.querySelector('strong').textContent = panel.getAttribute('aria-label'); // NEW
		var names = { circle: 'Circle', rounded: 'Rounded square', square: 'Square', hexagon: 'Hexagon', landscape: 'Landscape (16:9)' }; // CHANGE
		(control.trellisAvatarOptions.shapes || ['circle', 'rounded', 'square', 'hexagon']).forEach(function(shape) { // CHANGE: landscape is opt-in for projects only.
			var button = documentRef.createElement('button'); // NEW
			button.type = 'button'; // NEW
			button.dataset.avatarShape = shape; // NEW
			button.dataset.trellisButtonException = 'avatar'; // NEW: shape selectors retain their documented avatar geometry and receive semantic classes below.
			button.setAttribute('aria-pressed', 'false'); // NEW
			button.innerHTML = '<span aria-hidden="true" class="trellis-avatar-shape-icon" data-shape="' + shape + '"></span>'; // NEW
			button.appendChild(documentRef.createTextNode(names[shape])); // NEW
			panel.querySelector('.trellis-avatar-shapes').appendChild(button); // NEW
		}); // NEW
		panel.querySelectorAll('button').forEach(function(button) { // NEW: use the shared semantic contract even before plugins initialize.
			var variant = button.dataset.avatarAction == 'save' ? 'add' : button.dataset.avatarAction == 'cancel' ? 'close' : 'neutral'; // NEW
			button.dataset.trellisButtonVariant = variant; // NEW
			button.className = 'trellis-button trellis-button-' + variant + (variant == 'add' ? ' trellis-button-filled' : ''); // NEW
		}); // NEW
		var guide = documentRef.createElement('span'); // NEW
		guide.className = 'trellis-avatar-guide'; // NEW
		guide.setAttribute('aria-hidden', 'true'); // NEW
		guide.setAttribute('inert', ''); // NEW: decorative overflow never adds keyboard or assistive-technology targets.
		guide.hidden = true; // NEW
		guide.innerHTML = '<span class="trellis-avatar-guide-frame"><img class="trellis-avatar-image trellis-avatar-guide-image" alt="" draggable="false"></span>'; // NEW
		wrap.appendChild(guide); // NEW
		var draft = { panel: panel, guide: guide, image: null, zoom: 1, centerX: 0.5, centerY: 0.5, shape: control.trellisAvatarOptions.defaultShape || 'rounded', aspectRatio: control.trellisAvatarOptions.aspectRatio || 1, loading: true }; // CHANGE
		control.trellisAvatarEdit = draft; // NEW
		addClass(wrap, 'trellis-avatar-editing'); // NEW
		wrap.querySelector('.trellis-avatar-add').hidden = true; // NEW: the add cue must not overlap a loading or unsaved photo.
		wrap.querySelector('.trellis-avatar-edit').hidden = true; // NEW
		wrap.querySelector('.trellis-avatar-more').hidden = true; // NEW: an active crop session keeps its own controls visible without the resting cue.
		wrap.querySelector('.trellis-avatar-remove').hidden = true; // NEW
		(control.trellisAvatarOptions.editorHost || wrap.parentNode).appendChild(panel); // CHANGE: library controls occupy their own row without moving the photo.
		avatarError(control, ''); // NEW
		control.setAttribute('aria-label', 'Move photo. Use arrow keys to adjust the crop.'); // NEW
		control.title = 'Drag to move the photo'; // NEW
		panel.addEventListener('click', function(evt) { // NEW
			evt.stopPropagation(); // NEW
			var button = evt.target.closest('button'); // NEW
			if (button == null || !panel.contains(button) || draft.saving) return; // CHANGE
			if (button.dataset.avatarShape) { // NEW
				draft.stopDrag?.(); // CHANGE: shape changes retire a pointer gesture using the previous frame geometry.
				draft.shape = button.dataset.avatarShape; // NEW
				updateAvatarDraft(control); // NEW
				return; // NEW
			} // NEW
			switch (button.dataset.avatarAction) { // NEW
				case 'cancel': finishAvatarEditing(control, true); break; // NEW
				case 'save': saveAvatarDraft(control); break; // NEW
			} // NEW
		}); // NEW
		draft.onEscape = function(evt) { // NEW
			if (evt.key != 'Escape' || control.closest('[inert]')) return; // CHANGE: a confirmation above the crop owns Escape.
			evt.preventDefault(); // NEW
			evt.stopImmediatePropagation(); // NEW
			if (!draft.saving) finishAvatarEditing(control, true); // CHANGE
		}; // NEW
		documentRef.addEventListener('keydown', draft.onEscape, true); // CHANGE: Escape cancels the editor before dialog-level shortcuts can close the splash.
		draft.observer = new documentRef.defaultView.MutationObserver(function() { // NEW
			if (!control.isConnected) finishAvatarEditing(control, false); // NEW
		}); // NEW
		draft.observer.observe(documentRef.documentElement, { childList: true, subtree: true }); // NEW
		updateAvatarDraft(control); // NEW
		control.focus(); // NEW
		if (typeof wrap.parentNode.scrollIntoView == 'function') wrap.parentNode.scrollIntoView({ block: 'nearest' }); // NEW: keep the photo and editor together inside the splash's scroll region.
		return draft; // NEW
	} // NEW

	/** Decode and optionally bound the uncropped source; stale requests can never replace another session. */ // NEW
	function loadAvatarSource(control, sourceDataUrl, editing) { // NEW
		var draft = beginAvatarEditing(control); // NEW
		var request = control.trellisAvatarRequest = (control.trellisAvatarRequest || 0) + 1; // NEW
		if (draft.stopDrag != null) draft.stopDrag(); // NEW
		draft.loading = true; // NEW
		avatarError(control, ''); // NEW
		updateAvatarDraft(control); // NEW
		var image = new control.ownerDocument.defaultView.Image(); // NEW
		var current = function() { return control.isConnected && control.trellisAvatarEdit === draft && control.trellisAvatarRequest === request && control.trellisAvatarOptions.isActive?.() !== false; }; // CHANGE
		var failed = function() { // NEW
			if (!current()) return; // NEW
			draft.loading = false; // NEW
			updateAvatarDraft(control); // NEW
			avatarError(control, 'Could not read that avatar image. Choose a PNG, JPEG, or WebP image.'); // NEW
		}; // NEW
		image.onload = function() { // NEW
			if (!current()) return; // NEW
			try { // NEW
				var width = image.naturalWidth || image.width; // NEW
				var height = image.naturalHeight || image.height; // NEW
				if (!(width > 0 && height > 0)) throw new Error('Empty image'); // NEW
				if (Math.max(width, height) > 1024) { // NEW
					var canvas = control.ownerDocument.createElement('canvas'); // NEW
					var ratio = 1024 / Math.max(width, height); // NEW
					canvas.width = Math.max(1, Math.round(width * ratio)); // NEW
					canvas.height = Math.max(1, Math.round(height * ratio)); // NEW
					canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); // NEW
					sourceDataUrl = canvas.toDataURL('image/png'); // NEW
					image.src = sourceDataUrl; // NEW
					return; // NEW
				} // NEW
				draft.image = image; // NEW
				draft.sourceDataUrl = sourceDataUrl; // NEW
				draft.width = width; // NEW
				draft.height = height; // NEW
				draft.zoom = editing != null ? editing.zoom : 1; // NEW
				draft.centerX = editing != null ? editing.centerX : 0.5; // NEW
				draft.centerY = editing != null ? editing.centerY : 0.5; // NEW
				if (editing != null && (control.trellisAvatarOptions.shapes || ['circle', 'rounded', 'square', 'hexagon']).includes(editing.shape)) draft.shape = editing.shape; // CHANGE: project-only formats cannot enter a user photo editor.
				draft.loading = false; // NEW
				updateAvatarDraft(control); // NEW
			} catch (e) { failed(); } // NEW
		}; // NEW
		image.onerror = failed; // NEW
		try { // NEW
			if (!isValidAvatarDataUrl(sourceDataUrl)) throw new Error('Invalid image'); // NEW
			image.src = sourceDataUrl; // NEW
		} catch (e) { failed(); } // NEW
	} // NEW

	/** Pick from Pictures on desktop; use the browser picker only when native IPC is unavailable. */ // NEW
	function openAvatarPicker(control) { // NEW
		var documentRef = control.ownerDocument; // NEW
		var request = control.trellisAvatarRequest = (control.trellisAvatarRequest || 0) + 1; // NEW
		var current = function() { return control.isConnected && control.trellisAvatarRequest === request && control.trellisAvatarOptions.isActive?.() !== false; }; // CHANGE
		var failed = function() { if (current()) avatarError(control, 'Could not open that image. Choose a PNG, JPEG, or WebP image.'); }; // NEW
		avatarError(control, ''); // NEW
		if (typeof electron != 'undefined' && electron != null && typeof electron.request == 'function') { // NEW
			electron.request({ action: 'getPicturesFolder' }, function(folder) { // NEW
				if (!current()) return; // NEW
				electron.request({ action: 'showOpenDialog', defaultPath: folder, filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], properties: ['openFile'] }, function(paths) { // NEW
					if (!current() || paths == null || paths.length == 0) return; // NEW
					var path = paths[0]; // NEW
					if (!/\.(png|jpe?g|webp)$/i.test(path)) { failed(); return; } // NEW
					var mime = /\.png$/i.test(path) ? 'png' : /\.webp$/i.test(path) ? 'webp' : 'jpeg'; // NEW
					electron.request({ action: 'readFile', filename: path, encoding: 'base64' }, function(data) { // NEW
						if (current()) loadAvatarSource(control, 'data:image/' + mime + ';base64,' + data); // NEW
					}, failed); // NEW
				}, failed); // NEW
			}, failed); // NEW
			return; // NEW
		} // NEW
		var input = control.trellisAvatarInput; // NEW
		if (input == null) { // NEW
			input = documentRef.createElement('input'); // NEW
			input.type = 'file'; // NEW
			input.accept = 'image/png,image/jpeg,image/webp'; // NEW
			input.className = 'trellis-avatar-file-input'; // NEW
			input.addEventListener('change', function() { // NEW
				var file = input.files != null ? input.files[0] : null; // NEW
				var selectedRequest = input.trellisAvatarRequest; // NEW
				input.value = ''; // NEW
				if (file == null || !control.isConnected || selectedRequest !== control.trellisAvatarRequest) return; // NEW
				if (!isSupportedAvatarFile(file)) { avatarError(control, 'Choose a PNG, JPEG, or WebP image for your avatar.'); return; } // NEW
				var reader = new documentRef.defaultView.FileReader(); // NEW
				reader.onload = function(evt) { // NEW
					if (control.isConnected && selectedRequest === control.trellisAvatarRequest) loadAvatarSource(control, evt.target.result); // NEW
				}; // NEW
				reader.onerror = function() { // NEW
					if (control.isConnected && selectedRequest === control.trellisAvatarRequest) avatarError(control, 'Could not read that avatar image.'); // NEW
				}; // NEW
				try { reader.readAsDataURL(file); } catch (e) { reader.onerror(); } // NEW
			}); // NEW
			control.trellisAvatarInput = input; // NEW
		} // NEW
		input.trellisAvatarRequest = request; // NEW
		input.click(); // NEW
	} // NEW

	/** Pointer capture keeps dragging local; corners zoom proportionally around the fixed frame center. */ // NEW
	function startAvatarDrag(control, evt) { // NEW
		var draft = control.trellisAvatarEdit; // NEW
		if (draft == null || draft.saving || draft.loading || draft.image == null || evt.button != 0 || evt.isPrimary === false) return; // CHANGE: a second touch cannot take over an active photo gesture.
		var target = evt.target.closest('[data-avatar-corner]') || control; // NEW
		if (target === control && !control.contains(evt.target)) return; // NEW
		evt.preventDefault(); // NEW
		evt.stopPropagation(); // NEW
		if (draft.stopDrag != null) draft.stopDrag(); // NEW
		var rect = control.getBoundingClientRect(); // NEW
		var crop = avatarCrop(draft); // NEW
		var startX = evt.clientX, startY = evt.clientY, zoom = draft.zoom, centerX = draft.centerX, centerY = draft.centerY; // NEW
		var corner = target.dataset.avatarCorner; // NEW
		if (!corner) addClass(control, 'trellis-avatar-dragging'); // NEW: corner resizing keeps its directional cursor.
		var onMove = function(move) { // NEW
			if (move.pointerId != evt.pointerId) return; // NEW
			var dx = (move.clientX - startX) / rect.width; // NEW
			var dy = (move.clientY - startY) / rect.height; // NEW
			if (corner) { // NEW
				draft.zoom = zoom * Math.max(0.01, 1 + dx * (corner.indexOf('e') >= 0 ? 1 : -1) + dy * (corner.indexOf('s') >= 0 ? 1 : -1)); // NEW
			} else { // NEW
				draft.centerX = centerX - dx * crop.size / draft.width; // NEW
				draft.centerY = centerY - dy * crop.height / draft.height; // NEW
			} // NEW
			updateAvatarDraft(control); // NEW
		}; // NEW
		var stop = function(up) { // NEW
			if (up != null && up.pointerId != evt.pointerId) return; // NEW
			target.removeEventListener('pointermove', onMove); // NEW
			target.removeEventListener('pointerup', stop); // NEW
			target.removeEventListener('pointercancel', stop); // NEW
			target.removeEventListener('lostpointercapture', stop); // NEW
			removeClass(control, 'trellis-avatar-dragging'); // NEW: every pointer or editor cleanup restores the idle cursor.
			if (target.hasPointerCapture != null && target.hasPointerCapture(evt.pointerId)) target.releasePointerCapture(evt.pointerId); // NEW
			draft.stopDrag = null; // NEW
		}; // NEW
		draft.stopDrag = stop; // NEW
		target.addEventListener('pointermove', onMove); // NEW
		target.addEventListener('pointerup', stop); // NEW
		target.addEventListener('pointercancel', stop); // NEW
		target.addEventListener('lostpointercapture', stop); // NEW
		if (target.setPointerCapture != null) target.setPointerCapture(evt.pointerId); // NEW
	} // NEW

	/** The thumbnail selects files; a separate pencil enters composition without changing the splash layout. */ // NEW
	function createAvatarControl(documentRef, storageKey, options = {}) { // NEW
		var wrap = documentRef.createElement('div'); // NEW
		var control = documentRef.createElement('button'); // NEW
		control.trellisAvatarStorageKey = storageKey; control.trellisAvatarOptions = options; // CHANGE // NEW
		control.dataset.trellisButtonException = 'avatar'; // NEW
		wrap.className = 'trellis-avatar-wrap'; // NEW
		control.className = 'trellis-license-icon trellis-avatar-control'; // NEW
		control.type = 'button'; // NEW
		var placeholder = createIcon(documentRef, options.placeholderIcon || 'user'); // CHANGE // NEW
		addClass(placeholder, 'trellis-avatar-placeholder-icon'); // NEW
		control.appendChild(placeholder); // NEW
		wrap.appendChild(control); // NEW
		var add = documentRef.createElement('span'); // NEW
		add.className = 'trellis-avatar-add'; // NEW
		add.setAttribute('aria-hidden', 'true'); // NEW: the existing photo button owns the label and keyboard focus.
		add.appendChild(createIcon(documentRef, 'plus')); // NEW
		wrap.appendChild(add); // NEW: keep the badge outside the photo's clipping boundary.
		var more = documentRef.createElement('span'); // NEW
		more.className = 'trellis-avatar-more'; // NEW
		more.setAttribute('aria-hidden', 'true'); // NEW: decorative hint; the existing buttons retain their accessible names.
		more.textContent = '...'; // NEW
		wrap.appendChild(more); // NEW: keep the cue outside circular and polygonal photo masks.
		control.addEventListener('click', async function(evt) { // CHANGE // NEW
			evt.stopPropagation(); // NEW
			if (control.trellisAvatarEdit == null) { // CHANGE
				try { if (options.beforeEdit && !await options.beforeEdit()) return; if (!options.beforeEdit || control.isConnected) openAvatarPicker(control); } catch (error) { avatarError(control, error.message); } // NEW
			} // NEW // NEW
		}); // NEW
		control.addEventListener('keydown', function(evt) { // NEW
			var draft = control.trellisAvatarEdit; // NEW
			if (draft == null || draft.saving || draft.image == null || draft.loading || ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(evt.key) < 0) return; // NEW
			evt.preventDefault(); // NEW
			evt.stopPropagation(); // NEW
			var crop = avatarCrop(draft), step = evt.shiftKey ? 10 : 1; // NEW
			if (evt.key == 'ArrowLeft' || evt.key == 'ArrowRight') draft.centerX += (evt.key == 'ArrowLeft' ? 1 : -1) * step * crop.size / control.clientWidth / draft.width; // NEW
			else draft.centerY += (evt.key == 'ArrowUp' ? 1 : -1) * step * crop.height / control.clientHeight / draft.height; // NEW
			updateAvatarDraft(control); // NEW
		}); // NEW
		wrap.addEventListener('pointerdown', function(evt) { startAvatarDrag(control, evt); }); // NEW
		var edit = documentRef.createElement('button'); // NEW
		edit.type = 'button'; // NEW
		edit.className = 'trellis-avatar-edit trellis-button trellis-button-neutral'; // CHANGE: retain semantic styling during early startup.
		edit.dataset.trellisButtonVariant = 'neutral'; // CHANGE
		if (window.Trellis?.ui?.applyButtonStyle) window.Trellis.ui.applyButtonStyle(edit, 'neutral', { radius: '50%', padding: '3px' }); // NEW: shared paint and interaction states with existing badge geometry.
		edit.setAttribute('aria-label', options.label ? 'Edit ' + options.label : 'Edit photo'); // CHANGE // NEW
		edit.title = edit.getAttribute('aria-label'); // CHANGE // NEW
		edit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z"/></svg>'; // NEW
		edit.addEventListener('click', async function(evt) { // CHANGE // NEW
			evt.stopPropagation(); // NEW
			try { if (options.beforeEdit && !await options.beforeEdit()) return; } catch (error) { avatarError(control, error.message); return; } // NEW
			if (options.beforeEdit && !control.isConnected) return; // NEW
			var record = readAvatarRecord(storageKey); // NEW
			if (record != null) loadAvatarSource(control, record.editing != null ? record.editing.sourceDataUrl : record.dataUrl, record.editing); // NEW
		}); // NEW
		wrap.appendChild(edit); // NEW
		var remove = documentRef.createElement('button'); // NEW
		remove.type = 'button'; // NEW
		remove.className = 'trellis-avatar-remove trellis-button trellis-button-danger'; // CHANGE: removing a retained photo is destructive.
		remove.dataset.trellisButtonVariant = 'danger'; // CHANGE
		if (window.Trellis?.ui?.applyButtonStyle) window.Trellis.ui.applyButtonStyle(remove, 'danger', { radius: '50%', padding: '0', font: '16px Arial, sans-serif' }); // NEW: preserve the compact remove badge while using the shared contract.
		remove.textContent = '\u00d7'; // NEW
		remove.setAttribute('aria-label', options.removeLabel || 'Remove avatar'); // CHANGE // NEW
		remove.title = remove.getAttribute('aria-label'); // CHANGE // NEW
		remove.addEventListener('click', async function(evt) { // CHANGE
			evt.stopPropagation(); // NEW
			control.trellisAvatarRequest = (control.trellisAvatarRequest || 0) + 1; // NEW
			try { if (options.beforeEdit && !await options.beforeEdit()) return; if (options.allowRemove === false || options.canRemove?.() === false || options.beforeEdit && !control.isConnected) return; var cleared = clearAvatarRecord(storageKey); // CHANGE
			 if (cleared && typeof cleared.then === 'function') cleared = await cleared; if (!cleared) throw new Error(); } catch (error) { avatarError(control, options.label && error.message ? error.message : 'Could not remove the avatar. Try again.'); return; } // CHANGE // CHANGE
			renderAvatarControl(control); // NEW
		}); // NEW
		wrap.appendChild(remove); // NEW
		['nw', 'ne', 'sw', 'se'].forEach(function(corner) { // NEW
			var handle = documentRef.createElement('button'); // NEW
			handle.type = 'button'; // NEW
			handle.className = 'trellis-avatar-handle'; // NEW
			handle.dataset.avatarCorner = corner; // NEW
			handle.dataset.trellisButtonException = 'avatar'; // NEW
			handle.tabIndex = -1; // NEW
			handle.setAttribute('aria-label', 'Drag corner to resize photo'); // CHANGE
			handle.addEventListener('click', function(evt) { evt.stopPropagation(); }); // NEW
			wrap.appendChild(handle); // NEW
		}); // NEW
		var error = documentRef.createElement('div'); // NEW
		control.trellisAvatarError = error; // NEW
		error.className = 'trellis-avatar-error'; // NEW
		error.setAttribute('role', 'alert'); // NEW
		error.hidden = true; // NEW
		wrap.appendChild(error); // NEW
		renderAvatarControl(control); // NEW
		return wrap; // NEW
	} // NEW
	function ensureSavedLicenseAvatar(section) {
		if (window.TrellisProfileUI && window.trellisIdentity?.getProfile && section.dataset.avatarScope) { window.TrellisProfileUI.bindSplashAvatar(section); return; } // NEW
		var existingControl = section.querySelector('.trellis-avatar-control');
		var storageKey = section.dataset.avatarScope ? splashAvatarStorageKey + ':identity:' + section.dataset.avatarScope : splashAvatarStorageKey; // NEW
		if (existingControl != null && existingControl.trellisAvatarStorageKey != storageKey) { // NEW: a reused card cannot retain another identity's editor.
			finishAvatarEditing(existingControl, false); // NEW
			existingControl.parentNode.replaceWith(createAvatarControl(section.ownerDocument, storageKey)); // NEW
			return; // NEW
		} // NEW

		if (existingControl != null) {
			renderAvatarControl(existingControl);
			return;
		}

		var existingIcon = section.querySelector('.trellis-license-icon');
		var avatar = createAvatarControl(section.ownerDocument, storageKey); // CHANGE

		if (existingIcon != null && existingIcon.parentNode != null) {
			existingIcon.parentNode.replaceChild(avatar, existingIcon);
		} else {
			section.insertBefore(avatar, section.firstChild);
		}
	}

	function decorateSavedLicenseCard(container) {
		var sections = container.querySelectorAll('.trellis-splash-section, .trellis-saved-license-card');
		var foundSavedCard = false;

		for (var i = 0; i < sections.length; i++) {
			var heading = sections[i].querySelector('.trellis-saved-license-heading') || sections[i].querySelector('.trellis-card-heading') || sections[i].firstElementChild;

			if (heading != null && (heading.textContent == 'Saved license path' || heading.textContent == 'Saved license' || heading.textContent == 'License')) {
				foundSavedCard = true;
				heading.textContent = 'License';
				addClass(heading, 'trellis-saved-license-heading');
				addClass(sections[i], 'trellis-saved-license-card');
				var copy = heading.nextElementSibling;

				if (copy != null && !copy.classList.contains('trellis-saved-license-copy')) {
					var savedText = copy.textContent;
					var signerMarker = '. Signed by ';
					var signerIndex = savedText.indexOf(signerMarker);
					addClass(copy, 'trellis-saved-license-copy');

					if (signerIndex >= 0) {
						copy.textContent = '';
						var pathLine = container.ownerDocument.createElement('div');
						var signerLine = container.ownerDocument.createElement('div');
						var signerText = 'Signed by ' + savedText.substring(signerIndex + signerMarker.length);
						if (/\.\.$/.test(signerText)) signerText = signerText.substring(0, signerText.length - 1);
						pathLine.className = 'trellis-saved-license-path';
						signerLine.className = 'trellis-saved-license-signer';
						pathLine.textContent = savedText.substring(0, signerIndex + 1);
						signerLine.textContent = signerText;
						copy.appendChild(pathLine);
						copy.appendChild(signerLine);
					}
				}

				ensureSavedLicenseAvatar(sections[i]);
			}
		}

		return foundSavedCard;
	}

	function decorateButtons(container) {
		var buttons = container.querySelectorAll('button');

		for (var i = 0; i < buttons.length; i++) {
			buttons[i].setAttribute('type', 'button');

			if (buttons[i].textContent.indexOf('Explore and Support Trellis') >= 0) { // CHANGE: match the Home support label.
				addClass(buttons[i], 'trellis-support-action');
				prependButtonIcon(buttons[i], 'support');
			} else if (buttons[i].textContent.indexOf('Create New Garden') >= 0 || buttons[i].getAttribute('data-project-launcher') == 'open') { // CHANGE: retain primary decoration after combining Create/Open.
				addClass(buttons[i], 'trellis-primary-action');
				addClass(buttons[i], 'trellis-button-add');
				addClass(buttons[i], 'trellis-button-filled');
				prependButtonIcon(buttons[i], 'create');
			} else if (buttons[i].textContent.indexOf('Open Existing Garden') >= 0) {
				addClass(buttons[i], 'trellis-secondary-action');
				addClass(buttons[i], 'trellis-button-open');
				prependButtonIcon(buttons[i], 'open');
			} else if (buttons[i].textContent.indexOf('Change license') >= 0) {
				addClass(buttons[i], 'trellis-change-license');
				addClass(buttons[i], 'trellis-button-neutral');
			}
		}
	}

	function decorateRenderedState(splashDialog) {
		var container = splashDialog.container;
		var center = container.querySelector('.trellis-splash-center');
		if (center != null) { // NEW: normalize both source and bundled constructors after each license-state render.
			center.style.removeProperty('--trellis-surface-base'); // NEW
			center.style.removeProperty('--trellis-surface-ink'); // NEW
			var fields = center.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]),select,textarea'); // NEW
			for (var i = 0; i < fields.length; i++) { // NEW: legacy inline borders must use the startup token before shared styles load.
				fields[i].style.border = '1px solid var(--trellis-control-border,#8c7a65)'; // CHANGE: retain the constructor's one-pixel solid border when serializing or reopening a form.
			} // NEW
		} // NEW

		if (center != null && center.firstElementChild != null) {
			center.firstElementChild.setAttribute('role', 'heading');
			center.firstElementChild.setAttribute('aria-level', '1');

			if (center.querySelector('.trellis-splash-tagline') == null) {
				var insertBeforeNode = center.children.length > 1 ? center.children[1] : null;
				var stateIntro = insertBeforeNode;
				if (stateIntro != null && ((' ' + stateIntro.className + ' ').indexOf(' trellis-splash-section ') >= 0 || (' ' + stateIntro.className + ' ').indexOf(' trellis-license-contact-panel ') >= 0 || (' ' + stateIntro.className + ' ').indexOf(' trellis-saved-license-card ') >= 0)) stateIntro = null;
				var tagline = container.ownerDocument.createElement('div');
				tagline.className = 'trellis-splash-tagline';
				tagline.textContent = 'Plan Gardens. Grow Communities.'; // CHANGE: shared loading and splash tagline.
				if (stateIntro != null) addClass(stateIntro, 'trellis-splash-state-intro');
				center.insertBefore(tagline, insertBeforeNode);
			}
		}

		var savedState = decorateSavedLicenseCard(container);
		var stateIntro = container.querySelector('.trellis-splash-state-intro');
		if (stateIntro != null) stateIntro.hidden = savedState;

		if (savedState) {
			addClass(container, 'trellis-saved-state');
		} else {
			removeClass(container, 'trellis-saved-state');
		}
		decorateButtons(container);
		addClass(container.querySelector('.trellis-splash-actions') != null ?
			container.querySelector('.trellis-splash-actions').parentNode : null, 'trellis-splash-buttons');

		if (splashDialog.trellisOuterDialog != null) {
			updateCloseLabel(splashDialog, splashDialog.trellisOuterDialog);
		}
	}

	function removeLanguageControl(container) {
		var languageControls = container.querySelectorAll('.geAdaptiveAsset');

		for (var i = 0; i < languageControls.length; i++) {
			if (languageControls[i].parentNode == container) {
				container.removeChild(languageControls[i]);
			}
		}
	}

	function enhanceSplashDialog(baseSplashDialog, editorUi) {
		addClass(baseSplashDialog.container, 'trellis-splash-root');
		baseSplashDialog.container.setAttribute('data-trellis-surface-theme', 'parchment'); // NEW: startup always uses the fixed Parchment palette.
		baseSplashDialog.container.trellisSplashDialog = baseSplashDialog;
		removeLanguageControl(baseSplashDialog.container);
		decorateRenderedState(baseSplashDialog);
		if (window.TrellisGardenHome) window.TrellisGardenHome.attachSplash(baseSplashDialog, editorUi); // CHANGE: preserve the license presentation and attach login status and project launchers.
		baseSplashDialog.container.addEventListener('click', function() {
			decorateRenderedState(baseSplashDialog);
			if (window.TrellisGardenHome) window.TrellisGardenHome.attachSplash(baseSplashDialog, editorUi); // NEW: license completion may replace the central DOM.
		});
		return baseSplashDialog;
	}

	function isSafeBackgroundFilename(filename) {
		return typeof filename == 'string' && filename.length > 0 &&
			filename == filename.replace(/^.*[\\\\\/]/, '') && /\.(webp|jpe?g|png)$/i.test(filename);
	}

	function getSplashImagePath() {
		return typeof IMAGE_PATH != 'undefined' && IMAGE_PATH ? IMAGE_PATH : 'images';
	}

	function getSplashBackgroundLayer(backdrop) {
		if (backdrop == null || typeof document == 'undefined' || document.createElement == null) return null;
		var layer = backdrop.querySelector != null ? backdrop.querySelector('.trellis-splash-bg-image') : null;

		if (layer == null) {
			layer = document.createElement('img');
			layer.className = 'trellis-splash-bg-image';
			layer.alt = '';
			layer.setAttribute('aria-hidden', 'true');
			layer.draggable = false;
			if (backdrop.insertBefore != null) backdrop.insertBefore(layer, backdrop.firstChild);
			else if (backdrop.appendChild != null) backdrop.appendChild(layer);
		}

		return layer;
	}

	function scheduleSplashBackgroundReveal(backdrop) {
		var ownerWindow = backdrop != null && backdrop.ownerDocument != null ? backdrop.ownerDocument.defaultView : null;

		if (ownerWindow != null && typeof ownerWindow.requestAnimationFrame == 'function') {
			ownerWindow.requestAnimationFrame(function() {
				addClass(backdrop, 'trellis-splash-has-image');
			});
		} else {
			addClass(backdrop, 'trellis-splash-has-image');
		}
	}

	function applyBackgroundFilename(backdrop, filename) {
		if (backdrop == null || !isSafeBackgroundFilename(filename)) {
			return;
		}
		if (window.Image == null) {
			return;
		}
		if (backdrop.trellisSplashBackgroundFilename == filename ||
			backdrop.trellisSplashPendingBackgroundFilename == filename) {
			return;
		}

		var imagePath = getSplashImagePath();
		var backgroundUrl = imagePath + '/trellis-splash/' + encodeURIComponent(filename);
		var image = new window.Image();
		image.decoding = 'async';
		image.onload = function() {
			if (backdrop.trellisSplashPendingBackgroundFilename != filename) return;
			var layer = getSplashBackgroundLayer(backdrop);
			if (layer == null) return;
			layer.onload = function() {
				if (backdrop.trellisSplashPendingBackgroundFilename != filename &&
					backdrop.trellisSplashBackgroundFilename != filename) return;
				backdrop.trellisSplashPendingBackgroundFilename = null;
				backdrop.trellisSplashBackgroundFilename = filename;
				scheduleSplashBackgroundReveal(backdrop);
			};
			layer.onerror = function() {
				if (backdrop.trellisSplashPendingBackgroundFilename == filename) {
					backdrop.trellisSplashPendingBackgroundFilename = null;
				}
				if (!backdrop.style.getPropertyValue('--trellis-splash-image')) {
					removeClass(backdrop, 'trellis-splash-has-image');
					layer.removeAttribute('src');
				}
			};
			backdrop.style.setProperty('--trellis-splash-image', 'url("' + backgroundUrl + '")');
			layer.src = backgroundUrl;
		};
		image.onerror = function(event) {
			if (backdrop.trellisSplashPendingBackgroundFilename == filename) {
				backdrop.trellisSplashPendingBackgroundFilename = null;
			}
			if (!backdrop.style.getPropertyValue('--trellis-splash-image')) {
				backdrop.style.removeProperty('--trellis-splash-image');
				removeClass(backdrop, 'trellis-splash-has-image');
				var layer = backdrop.querySelector != null ? backdrop.querySelector('.trellis-splash-bg-image') : null;
				if (layer != null) layer.removeAttribute('src');
			}
		};
		getSplashBackgroundLayer(backdrop);
		backdrop.trellisSplashPendingBackgroundFilename = filename;
		image.src = backgroundUrl;
	}

	function requestBackground(backdrop) {
		applyBackgroundFilename(backdrop, defaultSplashBackgroundFilename);
		if (typeof electron == 'undefined' || electron.request == null) {
			return;
		}

		electron.request({ action: 'getTrellisSplashBackground' }, function(filename) {
			applyBackgroundFilename(backdrop, filename);
		}, function(error) {
			if (!backdrop.style.getPropertyValue('--trellis-splash-image')) {
				backdrop.style.removeProperty('--trellis-splash-image');
			}
		});
	}

	/** Gate-only visual preparation chooses one background and freezes fallback after three seconds. */ // NEW
	function prepareStartupVisuals(outerDialog) { // NEW
		var backdrop = outerDialog.bg, panel = outerDialog.container, cleanups = [], background, brand, selected = false, finished = false, resolveReady; // NEW
		outerDialog.trellisSplashVisualReady = new Promise(function(resolve) { resolveReady = resolve; }); // NEW
		addClass(backdrop, 'trellis-splash-background-settled'); // NEW: login and its ready background appear in the same paint, without a later fade.
		function finish() { // NEW
			if (finished) return; finished = true; window.clearTimeout(timer); cleanups.forEach(function(cleanup) { cleanup(); }); // NEW
			if (!background) { removeClass(backdrop, 'trellis-splash-has-image'); backdrop.style.removeProperty('--trellis-splash-image'); var layer = backdrop.querySelector('.trellis-splash-bg-image'); if (layer) layer.removeAttribute('src'); } // NEW
			if (!brand) addClass(panel, 'trellis-splash-no-brand-image'); // NEW: retain text branding and the reserved logo space.
			resolveReady(); // NEW
		} // NEW
		function check() { if (background !== undefined && brand !== undefined) finish(); } // NEW
		/** Decode before reporting readiness and detach listeners on completion or cancellation. */ // NEW
		function loadImage(image, url, complete) { // NEW
			var settled = false; // NEW
			function settle(ok) { if (finished || settled) return; settled = true; complete(ok); check(); } // NEW
			image.onload = function() { // NEW
				if (finished || settled) return; // NEW
				try { if (typeof image.decode === 'function') image.decode().then(function() { settle(true); }, function() { settle(false); }); else settle(true); } catch (error) { settle(false); } // NEW
			}; // NEW
			image.onerror = function() { settle(false); }; cleanups.push(function() { image.onload = image.onerror = null; }); image.src = url; // NEW
		} // NEW
		function selectBackground(filename) { // NEW
			if (finished || selected) return; selected = true; if (!isSafeBackgroundFilename(filename)) filename = defaultSplashBackgroundFilename; // NEW
			var url = getSplashImagePath() + '/trellis-splash/' + encodeURIComponent(filename); // NEW
			loadImage(getSplashBackgroundLayer(backdrop), url, function(ok) { // NEW
				background = ok; if (ok) { backdrop.trellisSplashBackgroundFilename = filename; backdrop.style.setProperty('--trellis-splash-image', 'url("' + url + '")'); addClass(backdrop, 'trellis-splash-has-image'); } // NEW
			}); // NEW
		} // NEW
		outerDialog.trellisSplashVisualCleanup = finish; var timer = window.setTimeout(finish, 3000); // NEW
		if (window.Image == null) { finish(); return finish; } // NEW
		loadImage(new window.Image(), getSplashImagePath() + '/trellis-splash/trellis-splash-icon.png', function(ok) { brand = ok; }); // NEW
		try { // NEW
			if (typeof electron === 'undefined' || electron.request == null) selectBackground(defaultSplashBackgroundFilename); // NEW
			else electron.request({ action: 'getTrellisSplashBackground' }, selectBackground, function() { selectBackground(defaultSplashBackgroundFilename); }); // NEW
		} catch (error) { selectBackground(defaultSplashBackgroundFilename); } // NEW
		return finish; // NEW
	} // NEW

	/** Startup fills the content viewport independently of editor chrome and page tabs. */ // CHANGE
	function getWorkspaceBounds() { // CHANGE: retain the workspace CSS variables with viewport-based values.
		var documentElement = document.documentElement;
		var viewportWidth = documentElement != null && documentElement.clientWidth > 0 ?
			documentElement.clientWidth : (window.innerWidth || 0);
		var viewportHeight = documentElement != null && documentElement.clientHeight > 0 ?
			documentElement.clientHeight : (window.innerHeight || 0);
		return { left: 0, top: 0, width: Math.max(0, viewportWidth), height: Math.max(0, viewportHeight) }; // CHANGE
	}

	function clampSplashSize(preferredSize, minimumSize, maximumSize) {
		return Math.max(minimumSize, Math.min(maximumSize, preferredSize));
	}

	function calculateSplashLayout(bounds) {
		var preferredWidth = bounds.width * (1 - preferredHorizontalMarginRatio * 2);
		var preferredHeight = bounds.height * (1 - preferredVerticalMarginRatio * 2);
		var minimumMarginWidth = bounds.width * minimumHorizontalMarginRatio * 2;
		var minimumMarginHeight = bounds.height * minimumVerticalMarginRatio * 2;
		var compact = bounds.width - minimumMarginWidth < centeredDialogMinWidth ||
			bounds.height - minimumMarginHeight < centeredDialogMinHeight;

		return {
			compact: compact,
			width: compact ? bounds.width : clampSplashSize(preferredWidth, centeredDialogMinWidth, centeredDialogMaxWidth),
			height: compact ? bounds.height : clampSplashSize(preferredHeight, centeredDialogMinHeight, centeredDialogMaxHeight)
		};
	}

	function applyWorkspaceLayout(editorUi, outerDialog) {
		var bounds = getWorkspaceBounds(); // CHANGE: the card shares the backdrop's full content area.
		var layout = calculateSplashLayout(bounds);
		var targets = [outerDialog.container, outerDialog.bg];

		for (var i = 0; i < targets.length; i++) {
			if (targets[i] == null) continue;
			targets[i].style.setProperty('--trellis-workspace-left', bounds.left + 'px');
			targets[i].style.setProperty('--trellis-workspace-top', bounds.top + 'px');
			targets[i].style.setProperty('--trellis-workspace-width', bounds.width + 'px');
			targets[i].style.setProperty('--trellis-workspace-height', bounds.height + 'px');
			targets[i].style.setProperty('--trellis-workspace-center-x', (bounds.left + bounds.width / 2) + 'px');
			targets[i].style.setProperty('--trellis-workspace-center-y', (bounds.top + bounds.height / 2) + 'px');
			targets[i].style.setProperty('--trellis-splash-dialog-width', layout.width + 'px');
			targets[i].style.setProperty('--trellis-splash-dialog-height', layout.height + 'px');
		}

		if (layout.compact) addClass(outerDialog.container, 'trellis-splash-compact');
		else removeClass(outerDialog.container, 'trellis-splash-compact');
	}

	function setSplashChromeActive(editorUi, active) {
		if (editorUi == null || editorUi.container == null) return;
		if (active) addClass(editorUi.container, 'trellis-splash-active');
		else removeClass(editorUi.container, 'trellis-splash-active');
	}

	function decorateOuterDialog(editorUi, splashDialog, outerDialog, options) { // CHANGE
		if (outerDialog.trellisSplashCleanup != null) outerDialog.trellisSplashCleanup(); // CHANGE: finish the previous lifecycle before starting another image request.
		addClass(outerDialog.container, 'trellis-splash-dialog');
		outerDialog.container.setAttribute('data-trellis-surface-theme', 'parchment'); // NEW: the native shell shares the startup scope.
		addClass(outerDialog.bg, 'trellis-splash-backdrop');
		setSplashChromeActive(editorUi, true);
		applyWorkspaceLayout(editorUi, outerDialog);
		splashDialog.trellisOuterDialog = outerDialog;
		updateCloseLabel(splashDialog, outerDialog);
		var cleanupVisuals = options != null && options.waitForVisuals ? prepareStartupVisuals(outerDialog) : null; // NEW
		if (cleanupVisuals == null) requestBackground(outerDialog.bg); // CHANGE: ordinary splash callers keep their existing background behavior.
		var disposed = false;
		var resizeHandler = function() { applyWorkspaceLayout(editorUi, outerDialog); };
		var cleanup = function() {
			if (disposed) return;
			disposed = true;
			window.removeEventListener('resize', resizeHandler);
			if (cleanupVisuals != null) cleanupVisuals(); // NEW
			outerDialog.trellisSplashCleanup = null;
		};
		window.addEventListener('resize', resizeHandler);
		outerDialog.trellisSplashCleanup = cleanup;

		if (typeof outerDialog.close == 'function' && !outerDialog.trellisSplashCloseWrapped) {
			var baseClose = outerDialog.close;
			outerDialog.close = function() {
				var result = baseClose.apply(this, arguments);
				if (result !== false) {
					if (typeof this.trellisSplashCleanup == 'function') this.trellisSplashCleanup();
                    if (typeof splashDialog.stopNarration == 'function') splashDialog.stopNarration(); // NEW: successful close cancels narration.
					setSplashChromeActive(editorUi, false);
				}
				return result;
			};
			outerDialog.trellisSplashCloseWrapped = true;
		}
	}

	function install() {
		if (installed || typeof SplashDialog == 'undefined') return;
		installed = true;

		var BaseSplashDialog = SplashDialog;
		SplashDialog = function(editorUi, options) { // CHANGE
			return enhanceSplashDialog(new BaseSplashDialog(editorUi, options), editorUi); // CHANGE: identity onboarding uses the same license presentation.
		};

		if (typeof App != 'undefined' && App.prototype != null && App.prototype.showDialog != null) {
			var baseShowDialog = App.prototype.showDialog;
			App.prototype.showDialog = function(element) {
				var result = baseShowDialog.apply(this, arguments);

				if (element != null && element.trellisSplashDialog != null && this.dialog != null) {
					decorateOuterDialog(this, element.trellisSplashDialog, this.dialog);
				}

				return result;
			};
		}
	}

	window.TrellisSplashEnhancements = {
		decoratePhotoFrame: decoratePhotoFrame, // NEW: shared DOM decoration keeps diagram/export sources unchanged.
		createAvatarControl: createAvatarControl, // NEW: reuse one crop/picker implementation across profile surfaces.
		readAvatarRecord: readAvatarRecord, // NEW
		finishAvatarEditing: finishAvatarEditing,
		saveAvatarDraft: saveAvatarDraft, // CHANGE: owning surfaces can await Save before navigating.
		renderAvatarControl: renderAvatarControl, // NEW: project display refreshes reuse mounted editors. // NEW
		install: install,
		enhanceSplashDialog: enhanceSplashDialog,
		decorateOuterDialog: decorateOuterDialog,
		isSafeBackgroundFilename: isSafeBackgroundFilename
	};
})();
