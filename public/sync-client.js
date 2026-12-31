import {emptyState,cleanState,validateState,validateOperation,applyOperation,needsVocabularyCorrection} from './sync-model.js';
export class SyncEngine {
  constructor(words,onChange,onStatus,onWarning) {
    this.words=words;this.base=emptyState(words);this.queue=[];this.user=null;this.ready=false;this.busy=false;
    this.onChange=onChange;this.onStatus=onStatus;this.onWarning=onWarning;this.timer=null;
  }
  async request(method,operations) {
    let response, lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { const access=localStorage.getItem('word-pocket-access-code'); const headers=method==='POST'?{'Content-Type':'application/json'}:{}; if(access)headers['x-word-pocket-access']=access; response = await fetch('/api/sync',{method,credentials:'same-origin',cache:'no-store',headers,body:operations?JSON.stringify({operations}):undefined,signal:AbortSignal.timeout(30000)}); break; }
      catch (error) { lastError = error; if (attempt < 2 && (error.name === 'AbortError' || error.name === 'TimeoutError' || /abort|network/i.test(error.message))) await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1))); else throw error; }
    }
    if (!response) throw lastError || Error('同期に接続できません。');
    let result;try{result=await response.json();}catch{throw Error('同期に接続できません。アプリを開き直してください。');}
    if(!response.ok){const e=Error(result.error||'同期できませんでした。');e.status=response.status;throw e;}
    if(!result.userId||typeof result.userId!=='string')throw Error('ログイン情報を確認できません。');
    validateState(result.state);result.state=cleanState(result.state);return result;
  }
  storageKey(){return 'word-pocket-cloud-v2:'+this.user;}
  persist() {
    try {localStorage.setItem(this.storageKey(),JSON.stringify({base:this.base,queue:this.queue}));}
    catch{throw Error('端末に未送信の操作を保存できません。空き容量を確保してから再試行してください。');}
  }
  snapshot() {
    const value=structuredClone(this.base);
    for(const op of this.queue)applyOperation(value,op);
    return value;
  }
  emit(){this.onChange(this.snapshot());}
  perform(fields) {
    if(!this.ready)throw Error('初回の同期が完了するまでお待ちください。');
    if(this.queue.length>=500)throw Error('未送信の操作が500件あります。再接続してから続けてください。');
    const op={...fields,id:crypto.randomUUID()};validateOperation(op);
    const projected=this.snapshot();applyOperation(projected,op);
    if(new TextEncoder().encode(JSON.stringify(projected)).length>900000)throw Error('保存データが大きすぎます。単語やメモの量を減らしてください。');
    this.queue.push(op);
    try{this.persist();}catch(e){this.queue.pop();throw e;}
    this.emit();this.onStatus(`未送信 ${this.queue.length} 件`,false);
    clearTimeout(this.timer);this.timer=setTimeout(()=>this.sync(),fields.type==='note'?650:100);
    return op;
  }
  async sync() {
    if(this.busy)return;
    this.busy=true;this.onStatus('同期中…',false);
    try {
      if(!this.user) {
        const result=await this.request('GET');this.user=result.userId;
        const raw=localStorage.getItem(this.storageKey());
        if(raw){const cached=JSON.parse(raw);validateState(cached.base);if(!Array.isArray(cached.queue)||cached.queue.length>500)throw Error('未送信データを読み込めません。');for(const op of cached.queue)validateOperation(op);this.queue=cached.queue;}
        const legacy=localStorage.getItem('word-pocket-v1');
        if(legacy&&!localStorage.getItem('word-pocket-migration-v2')&&!this.queue.some(op=>op.type==='migrate')) {
          try{const old=cleanState(JSON.parse(legacy));this.queue.unshift({id:crypto.randomUUID(),type:'migrate',state:old});}
          catch{this.onWarning('以前のデータを自動で引き継げませんでした。元のデータは端末に残しています。');}
        }
        this.base=result.state;
        if(needsVocabularyCorrection(this.base)&&!this.queue.some(op=>op.type==='correctVocabulary'))this.queue.unshift({id:crypto.randomUUID(),type:'correctVocabulary'});
        const missing=this.words.filter(word=>!this.base.words.some(existing=>existing.id===word.id));
        if(missing.length&&!this.queue.some(op=>op.type==='catalog'))this.queue.unshift({id:crypto.randomUUID(),type:'catalog',words:missing});
        this.persist();
      }
      if(this.queue.length) {
        while(this.queue.length) {
          const batch=this.queue.slice(0,50);
          // Check the identity again before sending any cached operations.
          const identity=await this.request('GET');
          if(identity.userId!==this.user){this.ready=false;throw Error('ログイン中のアカウントが変わりました。元のアカウントで開き直してください。');}
          const result=await this.request('POST',batch);
          if(result.userId!==this.user){this.ready=false;throw Error('アカウントが変わりました。アプリを開き直してください。');}
          const ids=new Set(result.outcomes.map(o=>o.id));
          if(batch.some(op=>!ids.has(op.id)))throw Error('同期結果を確認できません。再試行します。');
          this.queue=this.queue.filter(op=>!ids.has(op.id));this.base=result.state;this.persist();
          if(batch.some(op=>op.type==='migrate'))localStorage.setItem('word-pocket-migration-v2',this.user);
          for(const outcome of result.outcomes)if(outcome.warning)this.onWarning(outcome.warning);
          this.ready=true;this.emit();
        }
      } else {
        const result=await this.request('GET');
        if(result.userId!==this.user){this.ready=false;throw Error('アカウントが変わりました。アプリを開き直してください。');}
        // New user input may have arrived while this GET was pending. Keep its outbox.
        this.base=result.state;this.persist();this.ready=true;this.emit();
      }
      this.onStatus(this.queue.length?`未送信 ${this.queue.length} 件`:'同期済み · '+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}),true);
    } catch(e) {
      if(e.status===401)this.ready=false;
      this.onStatus(this.queue.length?`未送信 ${this.queue.length} 件 · 再接続後に同期`:'同期できません · 再試行してください',false);
      const aborted=e.name==='AbortError'||e.name==='TimeoutError'||/abort/i.test(e.message);
      this.onWarning(aborted?'同期が時間内に完了しませんでした。通信状態を確認して再試行してください。':e.message);
    } finally {
      this.busy=false;
      if(this.queue.length&&this.ready){clearTimeout(this.timer);this.timer=setTimeout(()=>this.sync(),10000);}
    }
  }
}
