import type { SpeechRate, VoiceAccent } from './settings/model';

// Pronunciation through the browser's own speech engine (Web Speech API): free, and works offline where the device has
// voices installed. Picks a voice for the wanted accent, else any English voice.
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

function pickVoice(lang: VoiceAccent): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang === lang && v.localService) ?? voices.find((v) => v.lang === lang)
    ?? voices.find((v) => v.lang.replace('_', '-').startsWith(lang)) ?? voices.find((v) => v.lang.startsWith('en'));
}

export function speak(text: string, accent: VoiceAccent, rate: SpeechRate = 'normal') {
  if (!canSpeak() || !text.trim()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = accent;
  u.rate = rate === 'slow' ? 0.7 : 0.95;
  const voice = pickVoice(accent);
  if (voice) u.voice = voice;
  synth.speak(u);
}
