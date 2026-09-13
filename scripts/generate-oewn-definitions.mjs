import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';

const [archive, output] = process.argv.slice(2);
if (!archive || !output) throw Error('Usage: node scripts/generate-oewn-definitions.mjs OEWN_ARCHIVE OUTPUT_FILE');
const readArchiveJson = name => JSON.parse(execFileSync('unzip', ['-p', archive, name], {encoding:'utf8', maxBuffer:40 * 1024 * 1024}));
const files = execFileSync('unzip', ['-Z1', archive], {encoding:'utf8'}).trim().split('\n');
const wordSource = JSON.parse((await readFile('public/words.js', 'utf8')).replace(/^window.SEED=/, '').replace(/;\s*$/, ''));
const normalize = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const needed = new Map(wordSource.map(word => [normalize(word.word), word.id]));
const supplementalDefinitions = {
  albeit: [{partOfSpeech:'conjunction', definition:'although; even though', example:''}],
};
const synsets = new Map();
for (const name of files.filter(name => /^(adj|adv|noun|verb)\..+\.json$/.test(name))) {
  for (const [id, data] of Object.entries(readArchiveJson(name))) synsets.set(id, data);
}
const definitions = {};
for (const name of files.filter(name => /^entries-[a-z0-9]\.json$/.test(name))) {
  for (const [lemma, entries] of Object.entries(readArchiveJson(name))) {
    const key = needed.get(normalize(lemma)); if (!key || definitions[key]) continue;
    const senses = [];
    for (const [partOfSpeech, entry] of Object.entries(entries)) for (const sense of entry.sense || []) {
      const synset = synsets.get(sense.synset), definition = synset?.definition?.[0];
      if (definition && !senses.some(item => item.definition === definition)) senses.push({partOfSpeech, definition, example:synset.example?.[0] || ''});
      if (senses.length === 2) break;
    }
    if (senses.length) definitions[key] = senses;
  }
}
for (const [word, definition] of Object.entries(supplementalDefinitions)) if (!definitions[word]) definitions[word] = definition;
const missing = wordSource.filter(word => !definitions[word.id]).map(word => word.word);
await writeFile(output, `// Open English WordNet 2025 — CC BY 4.0; attribution in the app.\nwindow.OEWN_DEFINITIONS=${JSON.stringify(definitions)};\n`);
console.log(`Generated ${Object.keys(definitions).length}/${wordSource.length} definitions. Missing: ${missing.join(', ')}`);
