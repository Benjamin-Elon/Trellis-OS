/** Shared field photo normalization; no originals or camera metadata enter saved records. */ // NEW
(function (root) { // NEW
  'use strict'; // NEW

  async function normalize(file) { // NEW
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) throw Error('Choose a PNG, JPEG, or WebP photo under 20 MB.'); // NEW
    if (root.TrellisContentPolicy?.rasterInfo) root.TrellisContentPolicy.rasterInfo(new Uint8Array(await file.arrayBuffer())); // NEW
    const bitmap = await root.createImageBitmap(file); // NEW
    try { // NEW
      function render(edge, maximum) { // NEW
        const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height)), // NEW
          canvas = root.document.createElement('canvas'); // NEW
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); // NEW
        canvas.height = Math.max(1, Math.round(bitmap.height * scale)); // NEW
        const context = canvas.getContext('2d'); // NEW
        context.fillStyle = '#faf7f0'; // NEW
        context.fillRect(0, 0, canvas.width, canvas.height); // NEW
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); // NEW
        for (const quality of [0.9, 0.8, 0.65, 0.5]) { // NEW
          const value = canvas.toDataURL('image/jpeg', quality); // NEW
          if (value.length <= Math.ceil(maximum * 4 / 3) + 32) return value; // NEW
        } // NEW
        throw Error('This photo is too large. Choose a smaller image.'); // NEW
      } // NEW
      return { // NEW
        dataUrl: render(2048, 2 * 1024 * 1024), // NEW
        thumbnail: render(480, 128 * 1024) // NEW
      }; // NEW
    } finally { // NEW
      bitmap.close(); // NEW
    } // NEW
  } // NEW
  root.TrellisObservationPhotos = Object.freeze({ // NEW
    normalize // NEW
  }); // NEW
})(globalThis); // NEW
