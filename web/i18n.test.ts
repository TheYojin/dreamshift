import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DE, DE_CORE } from './i18n/de.ts';
import { FR, FR_CORE } from './i18n/fr.ts';
import { PARTS } from './i18n/de/index.ts';
import { langOf, serverText, translate } from './i18n.ts';
// @ts-ignore: plain .mjs script
import { scanWeb, keysUsed } from '../scripts/i18n-scan.mjs';

test('German keeps every placeholder of its English key', () => {
  const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const [en, de] of Object.entries(DE)) assert.equal(marks(de), marks(en), en);
});

test('the same key has the same German in every area', () => {
  const seen = new Map<string, [string, string]>();
  const clash: string[] = [];
  for (const [area, dict] of [['core', DE_CORE] as const, ...Object.entries(PARTS)]) {
    for (const [en, de] of Object.entries(dict)) {
      const was = seen.get(en);
      if (was && was[1] !== de) clash.push(`${en}: ${was[0]} "${was[1]}" vs ${area} "${de}"`);
      else seen.set(en, [area, de]);
    }
  }
  assert.deepEqual(clash, []);
});

test('translate: German text, English fallback, placeholders filled', () => {
  assert.equal(translate('de', 'Settings'), 'Einstellungen');
  assert.equal(translate('de', 'Not in the list'), 'Not in the list');
  assert.equal(translate('en', 'Settings'), 'Settings');
  assert.equal(translate('de', 'No chat here matches “{q}”.', { q: 'x' }), 'Kein Chat hier passt zu „x“.');
  assert.equal(translate('en', 'No chat here matches “{q}”.', { q: 'x' }), 'No chat here matches “x”.');
});

test('translate: key hints inside a text read Ctrl, Alt and Shift outside the Mac; values in vars stay as they are', () => {
  assert.equal(translate('en', 'New mail: ⌘↵ sends, Esc closes and keeps the draft'), 'New mail: Ctrl+↵ sends, Esc closes and keeps the draft');
  assert.equal(translate('en', 'Connectors · ⇧M'), 'Connectors · Shift+M');
  assert.equal(
    translate('en', 'Saved texts for your replies and new mail. Insert one with ⌘; or by typing ;name in any compose.'),
    'Saved texts for your replies and new mail. Insert one with Ctrl+; or by typing ;name in any compose.',
  );
  assert.equal(translate('en', '“{title}” needs you', { title: 'Notes ⌘K' }), '“Notes ⌘K” needs you');
});

test('serverText: key hints in server messages read Ctrl, Alt and Shift outside the Mac too', () => {
  assert.equal(
    serverText('Claude Code cannot run the model mock: Mock Loop does not have it. Download it (ollama pull mock) or pick another model: ⌘⇧M (⌘K → Model…).'),
    'Claude Code cannot run the model mock: Mock Loop does not have it. Download it (ollama pull mock) or pick another model: Ctrl+Shift+M (Ctrl+K → Model…).',
  );
  assert.equal(serverText('No place "x". Add it in ⌘K → Places first.'), 'No place "x". Add it in Ctrl+K → Places first.');
});

test('a context after ## picks the German but shows the plain English', () => {
  assert.equal(translate('en', 'Archive##verb'), 'Archive');
  assert.equal(translate('de', 'Archive##verb'), 'Archivieren');
  assert.equal(translate('de', 'Archive'), 'Archiv');
  assert.equal(translate('de', 'Unknown##ctx'), 'Unknown');
});

test('a key that starts with a Markdown ## heading keeps its headings', () => {
  const rules = '## Keep\n- A real person writes and waits for an answer\n\n## Archive\n- Newsletters, receipts, sign-in codes';
  assert.equal(translate('en', rules), rules);
  assert.equal(translate('en', 'Intro\n## Archive'), 'Intro\n## Archive');
});

test('langOf: only en, de, es and fr', () => {
  assert.equal(langOf('de'), 'de');
  assert.equal(langOf('es'), 'es');
  assert.equal(langOf('fr'), 'fr');
  assert.equal(langOf('ja'), 'en');
  assert.equal(langOf(undefined), 'en');
});

test('French keeps every placeholder of its English key', () => {
  const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const [en, fr] of Object.entries(FR)) assert.equal(marks(fr), marks(en), en);
});

test('French only translates keys German knows, so no key is a typo of an English text', () => {
  for (const key of Object.keys(FR)) assert.ok(Object.hasOwn(DE, key), key);
});

test('French core covers every German core key', () => {
  assert.deepEqual(Object.keys(DE_CORE).filter((k) => !Object.hasOwn(FR_CORE, k)), []);
});

test('French typography: a no-break space before : and a narrow one before ; ? ! and inside « »', () => {
  const bad: string[] = [];
  for (const [en, fr] of Object.entries(FR)) {
    if (/ [:;?!»]|« /.test(fr)) bad.push(en);
  }
  assert.deepEqual(bad, []);
  assert.equal(translate('fr', 'Custom: {cron}', { cron: '0 9 * * 1' }), 'Personnalisé\u00a0: 0 9 * * 1');
});

// The French of every app says vous to the person (web/i18n/fr.ts): a text that says tu reads as another app's.
// scans: ios/Dreamshift/i18n/i18n-fr-*.json android/app/src/main/assets/i18n/fr-*.json
test('French says vous to the person on the web, in the desktop app and on both phones', () => {
  const desktop = createRequire(import.meta.url)('../electron/i18n.cjs') as { FR: Record<string, string> };
  const phone = (dir: string, prefix: string) =>
    readdirSync(new URL(`../${dir}`, import.meta.url))
      .filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
      .map((f) => [`${dir}/${f}`, JSON.parse(readFileSync(new URL(`../${dir}/${f}`, import.meta.url), 'utf8'))] as const);
  // tu, ta, tes, toi, t’ and ton before a word (not "ton" or "le ton", the tone of a text), and the tu imperatives
  // whose third person is another word (Écris, not Écrit). Clique and Ouvre read the same for the agent's own steps,
  // so this cannot see those.
  const pronoun = /(?<![\p{L}\p{N}’'-])(?:tu|ta|tes|toi)(?![\p{L}\p{N}’'-])|(?<![\p{L}\p{N}’'-]|(?:le|un|du|de) )ton(?= \p{L})|(?<![\p{L}])t’(?=\p{L})|-toi(?!\p{L})/iu;
  const imperative = /(?<![\p{L}-])(?:Écris|Fais|Dis|Choisis|Saisis|Réponds|Attends|Prends|Mets|Lis|Reviens|Remplis|Vois)(?!\p{L})|(?<![\p{L}-])(?:écris|fais|dis|choisis|saisis|réponds|attends|prends|mets|lis)-(?:le|la|les|moi|nous)(?!\p{L})/u;
  const tu = (s: string) => pronoun.test(s) || imperative.test(s);
  for (const s of ['Tu vois', 'TA RÉPONSE', 'tes notes', 'avec toi', 'ton compte', 'pour t’aider', 'Connecte-toi', 'Écris-le ici', 'fais-le pour moi']) assert.ok(tu(s), s);
  for (const s of ['Votre réponse', 'le ton du texte', 'ton', 'bouton', 'tests', 'statut', 'L’agent clique sur Payer', 'Je le fais', 'Dreamshift réessaie de lui-même']) assert.ok(!tu(s), s);
  const bad: string[] = [];
  for (const [where, dict] of [['web', FR], ['desktop', desktop.FR], ...phone('ios/Dreamshift/i18n', 'i18n-fr-'), ...phone('android/app/src/main/assets/i18n', 'fr-')] as const) {
    for (const [en, fr] of Object.entries(dict as Record<string, string>)) {
      const text = fr.replace(/\{\w+\}/g, '').replace(/`[^`]*`/g, '');
      if (pronoun.test(text) || imperative.test(text)) bad.push(`${where}: ${en} => ${fr}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('translate: French text, English fallback, placeholders filled', () => {
  assert.equal(translate('fr', 'Settings'), 'Paramètres');
  assert.equal(translate('fr', 'Next run {when}', { when: 'demain' }), 'Prochaine exécution demain');
  assert.equal(translate('fr', 'Archive##verb'), 'Archiver');
  // A key French has not reached yet shows the English, never the German.
  assert.equal(translate('fr', 'Not in the list'), 'Not in the list');
});

test('every UI text in web/ goes through t() (node scripts/i18n-scan.mjs lists the rest)', () => {
  const hits = scanWeb() as { file: string; line: number; text: string }[];
  assert.deepEqual(hits.map((h) => `${h.file}:${h.line} ${h.text}`), []);
});

test('every key passed to t() has German and French', () => {
  const missingDe = (keysUsed() as { file: string; key: string }[]).filter((k) => !(k.key in DE)).map((k) => `${k.file}: ${k.key}`);
  assert.deepEqual(missingDe, []);
  const missingFr = (keysUsed() as { file: string; key: string }[]).filter((k) => !(k.key in FR)).map((k) => `${k.file}: ${k.key}`);
  assert.deepEqual(missingFr, []);
  assert.deepEqual(Object.keys(DE).filter((k) => !(k in FR)), []);
});

test('a key picked with ?:, || or ?? counts with each of its texts, so each needs German too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'td-i18n-scan-'));
  const file = join(dir, 'Pick.tsx');
  writeFileSync(file, 'export const f = (n: number, s?: string) => [tr(n === 1 ? "1 job" : "{n} jobs", { n }), t(s || "Untitled"), t(s ?? ""), translate("de", n ? ("Yes") : "No")];\n');
  try {
    const keys = (keysUsed([relative(fileURLToPath(new URL('..', import.meta.url)), file)]) as { key: string }[]).map((k) => k.key);
    assert.deepEqual(keys, ['1 job', '{n} jobs', 'Untitled', 'Yes', 'No']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
