import {readFile,writeFile} from 'node:fs/promises';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: node scripts/generate-details-from-markdown.mjs INPUT_MARKDOWN OUTPUT_FILE');
const source = await readFile(input, 'utf8'), words = JSON.parse((await readFile('public/words.js', 'utf8')).replace(/^window.SEED=/, '').replace(/;\s*$/, '')), sourceDetails = {};
const supplementalDetails = {
  agent: 'a person who acts for or represents another person or organization',
  lift: 'to raise something to a higher position',
};
for (const line of source.split(/\r?\n/)) {
  if (!line.startsWith('|') || line.includes('| No. |')) continue;
  const cells = line.split('|').map(cell => cell.trim());
  if (!/^\d{4}$/.test(cells[1])) continue;
  const word = cells[2], definition = cells[3];
  if (!word || !definition) throw Error(`説明を読み取れません: ${line}`);
  const id = word.toLowerCase();
  if (sourceDetails[id]) throw Error(`単語が重複しています: ${word}`);
  sourceDetails[id] = definition;
}
if (Object.keys(sourceDetails).length !== 1000) throw Error(`1,000語ではありません: ${Object.keys(sourceDetails).length}`);
const details = Object.fromEntries(words.map(({id,word}) => {
  const definition = sourceDetails[id] || supplementalDetails[id];
  if (!definition) throw Error(`説明がありません: ${word}`);
  return [id, {definition, example:`You may see the word “${word}” in English texts.`}];
}));
await writeFile(output, `// Generated from 1-1000_単語リスト.md.\nwindow.WORD_DETAILS=${JSON.stringify(details)};\n`);
console.log(`Generated ${Object.keys(details).length} word details.`);
