import { emptyState, validateOperation, applyOperation } from '../public/sync-model.js';
// ASSETS and SEED are generated from the checked-in public files by the build.
const json = (value,status=200) => new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const PRIMARY_ORIGIN = 'https://word-pocket-marukawa.ad-mwtpgj-mwtpgj-112.chatgpt.site';
function database(env) {
  if (!env.DB) throw Error('Database binding unavailable');
  return env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
}
async function readDocument(db,user) {
  const row=await db.prepare('SELECT revision, state FROM sync_documents WHERE user_id = ?').bind(user).first();
  return row ? {revision:row.revision,state:JSON.parse(row.state)} : {revision:0,state:emptyState(SEED)};
}
async function commit(db,user,operations) {
  const initial=JSON.stringify(emptyState(SEED));
  await db.prepare('INSERT OR IGNORE INTO sync_documents (user_id, revision, state, last_transaction) VALUES (?, 0, ?, ?)').bind(user,initial,'').run();
  for(let attempt=0;attempt<8;attempt++) {
    const snapshot=await readDocument(db,user);
    const placeholders=operations.map(()=>'?').join(',');
    const rows=await db.prepare(`SELECT operation_id, outcome FROM sync_receipts WHERE user_id = ? AND operation_id IN (${placeholders})`).bind(user,...operations.map(o=>o.id)).all();
    const acknowledged=new Map(rows.results.map(r=>[r.operation_id,JSON.parse(r.outcome)]));
    const fresh=[];
    for(const op of operations) {
      if(acknowledged.has(op.id))continue;
      const warning=applyOperation(snapshot.state,op);
      acknowledged.set(op.id,{warning});fresh.push({id:op.id,warning});
    }
    const outcomes=operations.map(op=>({id:op.id,...acknowledged.get(op.id)}));
    if(!fresh.length) return {...await readDocument(db,user),outcomes};
    const data=JSON.stringify(snapshot.state);
    if(new TextEncoder().encode(data).length>900000)throw new UserError('保存データが大きすぎます。単語やメモの量を減らしてください。',413);
    const transaction=crypto.randomUUID();
    const statements=[db.prepare('UPDATE sync_documents SET state = ?, revision = revision + 1, last_transaction = ? WHERE user_id = ? AND revision = ?').bind(data,transaction,user,snapshot.revision)];
    for(const item of fresh) statements.push(db.prepare('INSERT OR IGNORE INTO sync_receipts (user_id, operation_id, outcome) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM sync_documents WHERE user_id = ? AND last_transaction = ?)').bind(user,item.id,JSON.stringify({warning:item.warning}),user,transaction));
    const result=await db.batch(statements);
    if(result[0].meta.changes===1)return{revision:snapshot.revision+1,state:snapshot.state,outcomes};
  }
  throw new UserError('別の端末と同時に更新しています。少し待つと再同期します。',409);
}
class UserError extends Error {constructor(message,status=400){super(message);this.status=status;}}
function accessUser(request, ctx) {
  // Cloudflare Access injects this header after authenticating the request.
  // The Worker is protected at the edge, so this identity is the account key.
  const email=request.headers.get('Cf-Access-Authenticated-User-Email') || request.headers.get('cf-access-authenticated-user-email');
  if(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email.toLowerCase();
  const identity=ctx?.access?.getIdentity?.();
  if(identity?.email && typeof identity.email==='string') return identity.email.toLowerCase();
  return request.headers.get('oai-authenticated-user-id');
}
export default {
  async fetch(request,env,ctx) {
    const url=new URL(request.url);
    if(url.pathname==='/api/sync') {
      const user=accessUser(request,ctx);
      if(!user)return json({error:'Cloudflare Accessでログインしてください。'},401);
      if(user.length>300)return json({error:'Invalid identity'},401);
      try {
        const db=database(env);
        if(request.method==='GET')return json({userId:user,...await readDocument(db,user)});
        if(request.method!=='POST')return json({error:'Method not allowed'},405);
        // Production origin is fixed; local preview is deliberately loopback-only.
        const origin=request.headers.get('origin');
        const local=env.LOCAL_PREVIEW===true && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin||'');
        const allowedOrigin=env.PUBLIC_ORIGIN || PRIMARY_ORIGIN;
        if(origin!==allowedOrigin&&origin!==PRIMARY_ORIGIN&&!local)return json({error:'送信元を確認できません。アプリを開き直してください。'},403);
        if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'JSON required'},415);
        const text=await request.text();
        if(new TextEncoder().encode(text).length>1100000)return json({error:'送信データが大きすぎます。'},413);
        let body;
        try {body=JSON.parse(text);}catch{throw new UserError('JSONが正しくありません。');}
        if(!body||!Array.isArray(body.operations)||!body.operations.length||body.operations.length>50)throw new UserError('一度に同期できる操作は1〜50件です。');
        try {for(const op of body.operations)validateOperation(op);}catch(e){throw new UserError(e.message);}
        let result;
        try {result=await commit(db,user,body.operations);}catch(e){if(e instanceof UserError)throw e;if(/形式|文字|操作|単語|履歴|メモ/.test(e.message))throw new UserError(e.message);throw e;}
        return json({userId:user,...result});
      } catch(e) {
        if(e instanceof UserError)return json({error:e.message},e.status);
        console.error('Word Pocket sync unavailable',e.message);
        return json({error:'クラウドに接続できません。操作は端末に保持され、再接続時に同期します。'},503);
      }
    }
    if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});
    const path=url.pathname==='/'?'/index.html':url.pathname;
    if(!Object.hasOwn(ASSETS,path))return new Response('Not found',{status:404});
    const asset=ASSETS[path];
    const body=asset.encoding==='base64' ? Uint8Array.from(atob(asset.body), character => character.charCodeAt(0)) : asset.body;
    return new Response(request.method==='HEAD'?null:body,{headers:{'content-type':asset.type,'cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin'}});
  }
};
