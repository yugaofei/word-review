import { tempo } from './tempo.js?v=8';
const key = 'word-review-accent';
let accent = 'en-US';
try { if (localStorage.getItem(key) === 'en-GB') accent = 'en-GB'; } catch {}
export const getAccent = () => accent;
export function setAccent(value) {
  if (value === accent || !['en-US','en-GB'].includes(value)) return;
  stopAudio();
  accent = value;
  try { localStorage.setItem(key, value); } catch {}
}

// Compute the clip URL before the click so play() stays inside the iOS user gesture.
const clips = new WeakMap();
export async function prepareAudio(items) {
  window.speechSynthesis?.getVoices();
  if (!window.crypto?.subtle) return;
  await Promise.allSettled(items.map(async item => {
    const bytes = new TextEncoder().encode(item.speakText || item.answer);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    clips.set(item, Array.from(hash.slice(0, 12), b => b.toString(16).padStart(2, '0')).join(''));
  }));
}
let current;
export function stopAudio() {
  const task = current;
  if (!task) return;
  current = null;
  clearTimeout(task.timeout);
  task.button.removeAttribute('data-playing');
  task.button.removeAttribute('aria-busy');
  if (task.audio) task.audio.pause();
  if (task.utterance) window.speechSynthesis.cancel();
}
window.addEventListener('pagehide', stopAudio);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopAudio(); });

export function playAudio(item, button, notify, onStart) {
  stopAudio();
  const slow = button.hasAttribute('data-slow');
  const sentence = item.item_type === 'sentence';
  const task = current = { button, started: false };
  button.setAttribute('aria-busy','true');
  function started() {
    if (current !== task || task.started) return;
    task.started = true;
    clearTimeout(task.timeout);
    button.removeAttribute('aria-busy');
    button.dataset.playing = 'true';
    onStart();
  }
  function done() { if (current === task) stopAudio(); }
  function failed(message = '播放失败，请检查网络或设备语音后重试') {
    if (current !== task) return;
    done();
    notify(message);
  }
  function fallback() {
    if (current !== task || task.utterance) return;
    if (task.started) return failed();
    clearTimeout(task.timeout);
    task.audio?.pause();
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) return failed();
    const list = synth.getVoices();
    const matches = list.filter(v => v.lang.replace('_','-').toLowerCase() === accent.toLowerCase());
    if (list.length && !matches.length) return failed(`本机缺少${accent === 'en-GB' ? '英式' : '美式'}语音，请切换口音或检查网络`);
    const u = task.utterance = new SpeechSynthesisUtterance(item.speakText || item.answer);
    u.lang = accent;
    const quality = v => (/enhanced|premium|natural|neural|增强|优质/i.test(v.name) ? 4 : 0) + Number(v.localService === true);
    if (matches.length) u.voice = matches.sort((a,b) => quality(b)-quality(a))[0];
    u.rate = slow ? (sentence ? 0.68 : 0.72) : 0.88;
    u.onstart = () => { if (current === task) { started(); notify('正在使用设备语音'); } };
    u.onerror = () => failed();
    u.onend = done;
    task.timeout = setTimeout(() => failed(), 6000);
    try { synth.speak(u); } catch { failed(); }
  }
  if (!clips.has(item)) return fallback();
  const clip = `${clips.get(item)}-${accent.toLowerCase()}`;
  const url = new URL(`./voices8/${clip}.mp3`, import.meta.url);
  const audio = task.audio = new Audio(url.href);
  audio.preservesPitch = true;
  const normal = tempo[clip] ?? 1;
  const rate = slow ? Math.max(0.58, normal * (sentence ? 0.76 : 0.82)) : normal;
  audio.defaultPlaybackRate = audio.playbackRate = rate;
  audio.onplaying = () => { if (!task.utterance) started(); };
  audio.onended = () => { if (!task.utterance) done(); };
  audio.onerror = fallback;
  task.timeout = setTimeout(fallback, 5000);
  try { audio.play()?.catch(fallback); } catch { fallback(); }
}
