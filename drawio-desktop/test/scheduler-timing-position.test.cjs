const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const test = require('node:test'); // CHANGE
const vm = require('node:vm'); // CHANGE

const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const start = source.indexOf('    function positionSchedulerPopover('); // CHANGE
const position = vm.runInNewContext(source.slice(start, source.indexOf('    let scheduleWarningPopoverId', start)) + '\npositionSchedulerPopover;', {}); // CHANGE
const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height }); // CHANGE

/** Model measured CSS boxes, including the transformed root's scale, border, and scroll origin. */ // CHANGE
function fixture({ dialog = rect(100, 80, 800, 650), marker = rect(700, 500, 24, 24), scale = 1, placement = 'above-left' } = {}) { // CHANGE
    const viewport = { innerWidth: 1000, innerHeight: 800 }, size = { width: 340, height: 150 }, style = {}; // CHANGE
    const container = { ownerDocument: { defaultView: viewport }, getBoundingClientRect: () => dialog, offsetWidth: dialog.width / scale, offsetHeight: dialog.height / scale, clientLeft: 2, clientTop: 3, scrollLeft: 5, scrollTop: 7 }; // CHANGE
    const popup = { style, getBoundingClientRect: () => rect(0, 0, Math.min(size.width, parseFloat(style.maxWidth) || Infinity) * scale, Math.min(size.height, parseFloat(style.maxHeight) || Infinity) * scale) }; // CHANGE
    const trigger = { getBoundingClientRect: () => rect(200, 650, 160, 20) }; // CHANGE
    const state = { popup, trigger, anchor: { isConnected: true, getBoundingClientRect: () => marker }, placement }; // CHANGE
    const placed = () => { // CHANGE
        const dimensions = popup.getBoundingClientRect(); // CHANGE
        return rect(dialog.left + (parseFloat(style.left) + container.clientLeft - container.scrollLeft) * scale, dialog.top + (parseFloat(style.top) + container.clientTop - container.scrollTop) * scale, dimensions.width, dimensions.height); // CHANGE
    }; // CHANGE
    return { state, container, size, viewport, marker, dialog, placed, update: () => position(state, container) }; // CHANGE
} // CHANGE

test('above-left placement uses the marker and converts viewport coordinates into the root padding origin', () => { // CHANGE
    const f = fixture(); f.update(); const popup = f.placed(); // CHANGE
    assert.equal(popup.right, f.marker.left - 8); assert.equal(popup.bottom, f.marker.top - 8); // CHANGE
    assert.equal(parseFloat(f.state.popup.style.left), 255); assert.equal(parseFloat(f.state.popup.style.top), 266); // CHANGE
}); // CHANGE

test('appearing and disappearing errors grow upward while keeping the same lower-right anchor', () => { // CHANGE
    const f = fixture(); f.update(); const initial = f.placed(); // CHANGE
    f.size.height = 270; f.update(); const error = f.placed(); // CHANGE
    assert.equal(error.bottom, initial.bottom); assert.equal(error.right, initial.right); assert.equal(error.top, initial.top - 120); // CHANGE
    f.size.height = 150; f.update(); assert.deepEqual(f.placed(), initial); // CHANGE
}); // CHANGE

test('top-left edge clamping contains the popup instead of flipping below or right of the marker', () => { // CHANGE
    const f = fixture({ marker: rect(115, 95, 24, 24) }); f.update(); // CHANGE
    const popup = f.placed(); assert.equal(popup.left, 108); assert.equal(popup.top, 88); // CHANGE
    assert.ok(popup.right <= 892 && popup.bottom <= 722); // CHANGE
}); // CHANGE

test('long errors are capped to the visible dialog and viewport intersection', () => { // CHANGE
    for (const dialog of [rect(100, 80, 800, 650), rect(-120, -80, 800, 650), rect(700, 600, 400, 300)]) { // CHANGE
        const f = fixture({ dialog }); f.size.width = 2000; f.size.height = 2000; f.update(); const popup = f.placed(); // CHANGE
        assert.ok(popup.left >= Math.max(8, dialog.left + 8)); assert.ok(popup.right <= Math.min(992, dialog.right - 8) + 1e-8); // CHANGE
        assert.ok(popup.top >= Math.max(8, dialog.top + 8)); assert.ok(popup.bottom <= Math.min(792, dialog.bottom - 8) + 1e-8); // CHANGE
    } // CHANGE
}); // CHANGE

test('scaled dialog coordinates keep the popover within visible bounds', () => { // CHANGE
    const f = fixture({ scale: 1.25 }); f.update(); const popup = f.placed(); // CHANGE
    assert.equal(popup.right, f.marker.left - 8); assert.equal(popup.bottom, f.marker.top - 8); // CHANGE
}); // CHANGE

test('a missing marker falls back to the summary trigger with above-left clamping', () => { // CHANGE
    const f = fixture(); f.state.anchor.isConnected = false; f.update(); const popup = f.placed(); // CHANGE
    assert.equal(popup.left, 108); assert.equal(popup.bottom, 642); // CHANGE
}); // CHANGE

test('shared non-timing callers keep the existing fixed-position preference', () => { // CHANGE
    const f = fixture({ placement: undefined }); delete f.state.placement; delete f.state.anchor; f.update(); // CHANGE
    assert.equal(f.state.popup.style.left, '200px'); assert.equal(f.state.popup.style.top, '492px'); // CHANGE: insufficient room below retains the existing above-trigger fallback.
}); // CHANGE

test('window explanations center above their segment within the Timeline panel', () => { // CHANGE
    const f = fixture({ placement: 'above-center', marker: rect(600, 500, 100, 16) }); // CHANGE
    f.state.boundsElement = { getBoundingClientRect: () => rect(380, 200, 500, 500) }; f.update(); const popup = f.placed(); // CHANGE
    assert.equal(popup.left + popup.width / 2, 650); assert.equal(popup.bottom, 492); assert.ok(popup.left >= 388 && popup.right <= 872); // CHANGE
}); // CHANGE

test('window explanations fall below when there is insufficient room above', () => { // CHANGE
    const f = fixture({ placement: 'above-center', marker: rect(600, 95, 100, 16) }); f.update(); // CHANGE
    assert.equal(f.placed().top, 119); // CHANGE
}); // CHANGE

test('window explanations shrink to narrow panels and stay inside the visible scheduler body', () => { // CHANGE
    const f = fixture({ placement: 'above-center', marker: rect(700, 350, 80, 16) }); f.size.height = 1000; // CHANGE
    f.state.boundsElement = { getBoundingClientRect: () => rect(600, 200, 250, 400) }; // CHANGE
    f.state.clipElement = { getBoundingClientRect: () => rect(100, 200, 800, 300) }; f.update(); const popup = f.placed(); // CHANGE
    assert.equal(popup.width, 234); assert.ok(popup.left >= 608 && popup.right <= 842); assert.ok(popup.top >= 208 && popup.bottom <= 492); // CHANGE
}); // CHANGE

test('centered window placement preserves the transformed host coordinate conversion', () => { // CHANGE
    const f = fixture({ placement: 'above-center', scale: 1.25, marker: rect(500, 500, 100, 16) }); f.update(); const popup = f.placed(); // CHANGE
    assert.equal(popup.left + popup.width / 2, 550); assert.equal(popup.bottom, 492); // CHANGE
}); // CHANGE
