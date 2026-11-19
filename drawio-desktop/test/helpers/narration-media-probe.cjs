/** Observe native playback phases while isolating tests from installed speech voices. */ // NEW
function observeNarration() { // NEW
    const NativeAudio = window.Audio, clips = [], spoken = [], csp = []; // NEW
    window.narrationProbe = { clips, spoken, csp }; // NEW
    document.addEventListener('securitypolicyviolation', event => { // NEW
        if (event.effectiveDirective === 'media-src') csp.push(event.effectiveDirective); // NEW
    }); // NEW
    window.Audio = function (src) { // NEW
        const audio = new NativeAudio(src), clip = { src, status: 'loading', time: 0 }; // NEW
        clips.push(clip); // NEW
        audio.addEventListener('loadedmetadata', () => { clip.duration = audio.duration; }); // NEW
        audio.addEventListener('playing', () => { clip.status = 'playing'; }); // NEW
        audio.addEventListener('timeupdate', () => { clip.time = Math.max(clip.time, audio.currentTime); }); // NEW
        audio.addEventListener('ended', () => { clip.status = 'ended'; }); // NEW
        audio.addEventListener('error', () => { clip.mediaError = audio.error && { code: audio.error.code, message: audio.error.message }; }); // NEW
        const play = audio.play.bind(audio); // NEW
        audio.play = () => play().catch(error => { clip.playError = { name: error.name, message: error.message }; throw error; }); // NEW
        return audio; // NEW
    }; // NEW
    speechSynthesis.speak = utterance => { // NEW
        spoken.push(utterance.text); // NEW
        setTimeout(() => utterance.onend?.(), 0); // NEW
    }; // NEW
} // NEW

const observeNarrationScript = '(' + observeNarration.toString() + ')()'; // NEW
module.exports = { observeNarrationScript }; // NEW
