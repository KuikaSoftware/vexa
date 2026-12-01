/**
 * ensureMeetingMicOn — the bot turns a microphone the meeting turned off back on before speaking.
 *
 * The fake page behaves as Meet did live on 01.12.2026: a page-side `element.click()` (isTrusted=false)
 * leaves the control off, only Playwright's input (locator().click()) turns it on, and while a
 * meeting dialog is open its scrim takes that click (Playwright times out). RED on the version that
 * clicked page-side, and on the one that clicked without closing the dialog first.
 * Run: npx tsx src/mic-on.test.ts
 */
import { ensureMeetingMicOn } from './capture-bridge.js';

const origLog = console.log, origErr = console.error;
let failed = 0;
const check = (name: string, cond: boolean, detail?: string) => {
  origLog(`  ${cond ? '✅' : '❌'} ${name}${cond || !detail ? '' : ` — ${detail}`}`);
  if (!cond) failed++;
};

class Btn {
  attrs: Record<string, string>;
  constructor(label: string, public onTrusted: (b: Btn) => void = () => {}, public textContent = '') {
    this.attrs = { 'aria-label': label, role: 'button' };
  }
  getAttribute(n: string): string | null { return n in this.attrs ? this.attrs[n] : null; }
  setAttribute(n: string, v: string): void { this.attrs[n] = v; }
  removeAttribute(n: string): void { delete this.attrs[n]; }
  click(): void { /* Meet ignores untrusted clicks */ }
}

class Dialog {
  open = true;
  constructor(public textContent: string, public buttons: Btn[]) {}
  getBoundingClientRect() { return this.open ? { width: 400, height: 200 } : { width: 0, height: 0 }; }
  querySelectorAll(): Btn[] { return this.buttons; }
}

function meeting(buttons: Btn[], dialog?: Dialog) {
  const all = () => [...buttons, ...(dialog?.open ? dialog.buttons : [])];
  const doc = {
    querySelectorAll(sel: string): unknown[] {
      if (sel.includes('role="dialog"')) return dialog?.open ? [dialog] : [];
      const mark = sel.match(/^\[([a-z-]+)\]$/);
      if (mark) return all().filter((b) => mark[1] in b.attrs);
      return all();
    },
  };
  const page = {
    async evaluate<A, R>(fn: (arg: A) => R, arg: A): Promise<R> {
      const g = globalThis as { document?: unknown };
      const prev = g.document;
      g.document = doc;
      try { return await fn(arg); } finally { g.document = prev; }
    },
    keyboard: { async press(_k: string) { /* this dialog ignores Escape, as Meet's scrim dialogs do */ } },
    locator(sel: string) {
      return {
        first: () => ({
          async click() {
            const el = doc.querySelectorAll(sel)[0] as Btn | undefined;
            if (!el) throw new Error(`no ${sel}`);
            const inDialog = !!dialog?.buttons.includes(el);
            if (dialog?.open && !inDialog) throw new Error('TimeoutError: locator.click: a dialog scrim intercepts pointer events');
            el.onTrusted(el);
          },
        }),
      };
    },
  };
  return page as never;
}

const lines: string[] = [];
console.log = (m: string) => { lines.push(m); };
console.error = (m: string) => { lines.push(m); };
const run = async () => {
  const turnOn = (b: Btn) => { b.attrs['aria-label'] = 'Turn off microphone (ctrl + d)'; };

  // 1. Meet muted the bot on joining a call of five: a trusted click turns it on.
  lines.length = 0;
  const tile = new Btn("Mute Bob's microphone", () => { throw new Error('a tile was clicked'); });
  const mic = new Btn('Turn on microphone (ctrl + d)', turnOn);
  const on = await ensureMeetingMicOn(meeting([tile, mic]));
  check('a muted microphone is turned on with trusted input', on && mic.attrs['aria-label'].startsWith('Turn off'), mic.attrs['aria-label']);
  check('and logged as turned on', lines.some((l) => l.includes('turned it on to speak')), JSON.stringify(lines));

  // 2. Already on: nothing is clicked, nothing logged.
  lines.length = 0;
  const live = new Btn('Turn off microphone (ctrl + d)', () => { throw new Error('clicked a live mic'); });
  check('a live microphone is left alone', await ensureMeetingMicOn(meeting([live])) && lines.length === 0, JSON.stringify(lines));

  // 3. A host's lock: the click changes nothing; never logged as turned on.
  lines.length = 0;
  const locked = new Btn('Turn on microphone (ctrl + d)');
  const lockedOn = await ensureMeetingMicOn(meeting([locked]));
  check('a locked microphone reports off', !lockedOn);
  check('and is logged as staying off, not as turned on',
    lines.some((l) => l.includes('stays off')) && !lines.some((l) => l.includes('turned it on')), JSON.stringify(lines));

  // 4. Someone muted the bot and Meet put a dialog over the call: it is closed with its own button,
  //    then the microphone is turned on.
  lines.length = 0;
  const muted = new Btn('Turn on microphone (ctrl + d)', turnOn);
  const dialog = new Dialog('Alice muted you. You can unmute yourself.', []);
  dialog.buttons.push(new Btn('', () => { dialog.open = false; }, 'Got it'));
  const afterDialog = await ensureMeetingMicOn(meeting([muted], dialog));
  check('a dialog over the call is closed with its own button', !dialog.open, JSON.stringify(lines));
  check('then the microphone is turned on', afterDialog && muted.attrs['aria-label'].startsWith('Turn off'), muted.attrs['aria-label']);
  check("and the dialog's text is logged", lines.some((l) => l.includes('muted you')), JSON.stringify(lines));
};
run().then(() => {
  console.log = origLog; console.error = origErr;
  if (failed) { console.error(`❌ ${failed} failed`); process.exit(1); }
  console.log('✅ mic-on: all passed');
}, (e) => { console.log = origLog; console.error = origErr; console.error(e); process.exit(1); });
