import {readFile,mkdir,writeFile,readdir,rm,cp} from 'node:fs/promises';
const assets={};
for(const name of await readdir('public')) {
  const type=name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';
  assets['/'+name]={type,body:await readFile('public/'+name,'utf8')};
}
const seed=JSON.parse(assets['/words.js'].body.replace(/^window.SEED=/,'').replace(/;\s*$/,''));
const model=(await readFile('public/sync-model.js','utf8')).replace(/^export /gm,'');
const worker=(await readFile('src/worker.js','utf8')).replace(/^import .*;\n/,'');
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',`const ASSETS=${JSON.stringify(assets)};\nconst SEED=${JSON.stringify(seed)};\n${model}\n${worker}`);
await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/.openai/drizzle',{recursive:true});
console.log('Built self-contained Worker, 1000-word application, and D1 migrations.');
