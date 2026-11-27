/** Real bounded PNG fixtures shared by native and renderer image tests. */ // NEW
const { deflateSync } = require('node:zlib'); // NEW
function png(width, height, color = [76, 128, 64]) { // NEW
    const crc = bytes => { let value = -1; for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = value >>> 1 ^ (value & 1 ? 0xedb88320 : 0); } return (value ^ -1) >>> 0; }; // NEW
    const chunk = (name, bytes) => { const type = Buffer.from(name), size = Buffer.alloc(4), checksum = Buffer.alloc(4); size.writeUInt32BE(bytes.length); checksum.writeUInt32BE(crc(Buffer.concat([type, bytes]))); return Buffer.concat([size, type, bytes, checksum]); }; // NEW
    const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2; // NEW
    const pixels = Buffer.alloc((width * 3 + 1) * height); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let channel = 0; channel < 3; channel++) pixels[y * (width * 3 + 1) + 1 + x * 3 + channel] = color[channel]; // NEW
    return 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]).toString('base64'); // NEW
} // NEW
function photo(target = 'full', color) { // NEW
    const dataUrl = png(target === 'full' ? 640 : 96, target === 'full' ? 360 : 96, color); // NEW
    return { version: '1', dataUrl, mimeType: 'image/png', updatedAt: '2026-11-26T00:00:00Z', editing: { sourceDataUrl: dataUrl, centerX: 0.5, centerY: 0.5, zoom: 1, shape: target === 'full' ? 'square' : 'rounded' } }; // NEW
} // NEW
module.exports = { png, photo, fullImage: photo(), thumbnailImage: photo('thumbnail') }; // NEW
