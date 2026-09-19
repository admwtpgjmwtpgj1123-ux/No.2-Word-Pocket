import { readFile, writeFile } from 'node:fs/promises';
const advancedPath = '/Users/marukawa_yuya/Library/Mobile Documents/iCloud~md~obsidian/Documents/01_MAIN_FOLDER_1/03_English/Vocabulary/英英英単語/上級/1-1000_単語リスト_上級.md';
const ultraPath = '/Users/marukawa_yuya/Library/Mobile Documents/iCloud~md~obsidian/Documents/01_MAIN_FOLDER_1/03_English/Vocabulary/英英英単語/超上級/1-1000_単語リスト_超上級.md';
function parse(text, level) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('|') || line.includes('| No. |')) continue;
    const cells = line.split('|').map(cell => cell.trim());
    if (!/^\d{4}$/.test(cells[1])) continue;
    const word = cells[2], definition = cells[3], example = cells[4], synonyms = cells[5] || '', antonyms = cells[6] || '';
    if (!word || !definition) throw Error(`説明を読み取れません: ${line}`);
    rows.push({id:word.toLowerCase(),word,stage:Math.ceil(Number(cells[1])/100),number:Number(cells[1]),level,definition,synonyms,antonyms,example:example || `You may see the word “${word}” in English texts.`});
  }
  if (rows.length !== 1000) throw Error(`${level}が1,000語ではありません: ${rows.length}`);
  return rows;
}
const all=[...parse(await readFile(advancedPath,'utf8'),'advanced'),...parse(await readFile(ultraPath,'utf8'),'ultra')];
if (new Set(all.map(row=>row.id)).size !== all.length) throw Error('単語IDが重複しています。');
await writeFile('public/words.js',`window.SEED=${JSON.stringify(all.map(({definition,synonyms,antonyms,example,...word})=>word))};\n`);
await writeFile('public/word-details.js',`// Generated from the advanced and ultra-advanced Markdown lists.\nwindow.WORD_DETAILS=${JSON.stringify(Object.fromEntries(all.map(({id,definition,synonyms,antonyms,example})=>[id,{definition,synonyms,antonyms,example}])))};\n`);
console.log('Generated 2,000 catalog entries.');
