/** createTtsPlayback(): stop() also stops a sentence whose audio has not arrived yet. */
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { createTtsPlayback } from './tts-playback.js';

let failed = 0;
const check = (name: string, cond: boolean, detail = ''): void => {
  console.log(`  ${cond ? '✅' : '❌'} ${name}${cond ? '' : '  — ' + detail}`);
  if (!cond) failed++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A player that takes PCM and exits when its input ends, like paplay. */
const fakePlayer = (started: string[]) => (): ChildProcess => {
  const p = new EventEmitter() as ChildProcess;
  const stdin = new PassThrough();
  Object.assign(p, { stdin, stderr: new PassThrough(), kill: () => { p.emit('exit', null); return true; } });
  started.push('play');
  stdin.on('finish', () => p.emit('exit', 0));
  stdin.resume();
  return p;
};

const main = async () => {
  let hungUp = false;
  // The TTS service: the first chunk comes after 150 ms, as a streamed reading does.
  const server = http.createServer((req, res) => {
    req.resume();
    res.on('close', () => { if (!res.writableEnded) hungUp = true; });
    setTimeout(() => { if (!res.destroyed) { res.writeHead(200); res.write(Buffer.alloc(4800)); } }, 150);
    setTimeout(() => { if (!res.destroyed) res.end(Buffer.alloc(4800)); }, 400);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as { port: number };
  process.env.TTS_SERVICE_URL = `http://127.0.0.1:${port}`;

  // Stopped while the sentence's first chunk is still on its way: it must not start playing.
  const started: string[] = [];
  const tts = createTtsPlayback(() => { /* */ }, { muteBetweenSpeaks: false, player: fakePlayer(started) });
  const t0 = Date.now();
  const speaking = tts.speak('Ekim cirosu bir virgül yedi milyon lira.');
  await sleep(50);
  tts.stop();
  await speaking;
  const took = Date.now() - t0;
  await sleep(200);
  check('a sentence stopped before its audio came never plays', started.length === 0, started.join(','));
  check('its speak resolves at once, not when the audio would have ended', took < 150, `${took} ms`);
  check('the service sees the hang-up', hungUp);

  // Played to the end when nobody stops it.
  const played: string[] = [];
  const tts2 = createTtsPlayback(() => { /* */ }, { muteBetweenSpeaks: false, player: fakePlayer(played) });
  await tts2.speak('Merhaba.');
  check('an unstopped sentence plays', played.length === 1);

  server.close();
  if (failed) { console.error(`tts-playback: ${failed} failed`); process.exit(1); }
  console.log('tts-playback: ok');
};
void main();
