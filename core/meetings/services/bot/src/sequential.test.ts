/** sequential(): overlapping calls run one after another, in order, and a failure does not block. */
import { sequential } from './sequential.js';

let failed = 0;
const check = (name: string, cond: boolean, detail = ''): void => {
  console.log(`  ${cond ? '✅' : '❌'} ${name}${cond ? '' : '  — ' + detail}`);
  if (!cond) failed++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  const log: string[] = [];
  let running = 0;
  let overlapped = false;
  const say = sequential(async (text: string, ms: number) => {
    running++;
    if (running > 1) overlapped = true;
    log.push(`start:${text}`);
    await sleep(ms);
    log.push(`end:${text}`);
    running--;
    if (text === 'bad') throw new Error('tts failed');
  });

  const a = say('first', 30);
  const b = say('bad', 5).catch(() => 'caught');
  const c = say('third', 1);
  await Promise.all([a, b, c]);

  check('calls never overlap', !overlapped);
  check('calls run in call order',
    log.join(',') === 'start:first,end:first,start:bad,end:bad,start:third,end:third', log.join(','));
  check('a failed call reaches its own caller', (await b) === 'caught');

  // Barge-in: cancel() drops the calls still waiting; the one already running is not touched here
  // (its playback is killed by the speaker's own stop()).
  const played: string[] = [];
  const speak = sequential(async (text: string) => { played.push(text); await sleep(20); });
  const first = speak('one');
  const second = speak('two');
  const third = speak('three');
  await sleep(5);
  speak.cancel();
  await Promise.all([first, second, third]);
  check('cancel drops the sentences queued behind the running one', played.join(',') === 'one', played.join(','));
  await speak('after');
  check('a call made after cancel runs', played.join(',') === 'one,after', played.join(','));
};

main().then(() => {
  if (failed) { console.error(`\n❌ sequential: ${failed} check(s) FAILED.`); process.exit(1); }
  console.log('\n✅ sequential: overlapping speaks play one after another.');
});
