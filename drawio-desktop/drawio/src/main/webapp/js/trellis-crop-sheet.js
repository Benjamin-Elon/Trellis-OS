/** Split a transparent botanical contact sheet in the browser, before review. */
(function (root) {
    'use strict';
    async function split(src, rows = 2, cols = 2) {
        const image = new Image();
        image.src = src;
        await image.decode();
        const w = image.naturalWidth, h = image.naturalHeight;
        if (w * h > 16e6 || w < cols * 100 || h < rows * 100) throw Error('Invalid illustration size');
        const make = (width, height) => Object.assign(document.createElement('canvas'), { width, height });
        const input = make(w, h).getContext('2d', { willReadFrequently: true });
        input.drawImage(image, 0, 0);
        const bitmap = input.getImageData(0, 0, w, h), pixels = bitmap.data;
        // Suppress low-alpha matte noise before downsampling against dark and light beds.
        for (let i = 3; i < pixels.length; i += 4) pixels[i] = Math.max(0, (pixels[i] - 50) * 255 / 205);
        input.putImageData(bitmap, 0, 0);
        const solid = (x, y) => pixels[(y * w + x) * 4 + 3] > 90;
        function cuts(n, size, count) {
            const result = [0];
            for (let i = 1; i < n; i++) {
                const center = i * size / n, margin = size / n * .2;
                let best = Infinity, pos;
                for (let x = Math.ceil(center - margin); x <= center + margin; x++) {
                    const score = count(x) + Math.abs(x - center) / size;
                    if (score < best) { best = score; pos = x; }
                }
                result.push(pos);
            }
            return result.concat(size);
        }
        const ys = cuts(rows, h, y => { let count = 0; for (let x = 0; x < w; x++) if (solid(x, y)) count++; return count; });
        const results = [];
        for (let r = 0; r < rows; r++) {
            const top = ys[r], bottom = ys[r + 1];
            const xs = cuts(cols, w, x => { let count = 0; for (let y = top; y < bottom; y++) if (solid(x, y)) count++; return count; });
            for (let c = 0; c < cols; c++) {
                let x0 = w, x1 = 0, y0 = h, y1 = 0, count = 0;
                for (let y = top; y < bottom; y++) for (let x = xs[c]; x < xs[c + 1]; x++) {
                    if (!solid(x,y)) continue;
                    count++;
                    x0 = Math.min(x, x0); x1 = Math.max(x, x1);
                    y0 = Math.min(y, y0); y1 = Math.max(y, y1);
                }
                const coverage = count / ((bottom - top) * (xs[c+1] - xs[c]));
                if (coverage < .025 || coverage > .88) throw Error('Illustration is empty or missing transparency');
                const width = x1 - x0 + 1, height = y1 - y0 + 1;
                const ratio = 122 / Math.max(width, height);
                const out = make(128, 128).getContext('2d');
                out.imageSmoothingQuality = 'high';
                out.drawImage(input.canvas, x0, y0, width, height, (128 - width * ratio) / 2, (128 - height * ratio) / 2, width * ratio, height * ratio);
                results.push(out.canvas.toDataURL('image/webp', .9));
            }
        }
        return results;
    }
    root.TrellisCropSheet = { split };
})(globalThis);
