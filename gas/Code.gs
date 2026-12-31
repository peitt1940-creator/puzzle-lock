/** 解謎密碼鎖 GAS 後台。執行 setup 一次，再以「我」執行、所有人可存取的網頁應用程式部署。 */
const COUNTS_ = ['any','1','2','3+'];
const GRADES_ = ['any','2','4'];
const MAX_BYTES_ = 8500000;
function setup() {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    if (!props.getProperty('BANK_FILE_ID')) {
      const folder = DriveApp.createFolder('解謎密碼鎖－私有題庫');
      const initial = {revision:0,puzzles:[{
        id:'demo',title:'試玩：數字密碼',password:'0427',count:'any',grade:'any',
        question:'提示：依序找出 0、4、2、7，輸入四位數密碼！',questionImage:'',
        successImage:'',reward:'恭喜！你成功打開電子鎖了。'
      }]};
      const file = folder.createFile('puzzle-bank.json',JSON.stringify(initial),MimeType.PLAIN_TEXT);
      props.setProperty('BANK_FILE_ID',file.getId());
    }
    if (!props.getProperty('AUTHOR_CODE')) {
      const newCode = Utilities.getUuid().replace(/-/g,'').slice(0,12);
      props.setProperty('AUTHOR_CODE',newCode);
      console.log('作者通行碼：'+newCode);
    } else console.log('作者通行碼已設定。如需查看或修改，請前往專案設定 → 指令碼屬性。');
    const bank=readBank_(), folder=imagesFolder_();
    let changed=false;
    for(const p of bank.puzzles) {
      for(const k of ['questionImage','successImage']) {
        if(typeof p[k]==='string' && p[k]) {p[k]=storeImage_(p[k],folder);changed=true;}
      }
    }
    if(changed){bank.revision++;writeBank_(bank);}
    console.log('題庫初始化完成，圖片資料夾：'+folder.getName()+'。保持私人，不需要對外分享。');
  } finally { lock.releaseLock(); }
}
function doGet() { return output_({ok:true,service:'puzzle-lock',version:3}); }
function output_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > MAX_BYTES_ * 2) throw new Error('請求資料過大或格式不正確。');
    const data = JSON.parse(raw);
    return output_(handle_(data));
  } catch (error) {
    // Do not log a request body: it may contain an author's code or images.
    return output_({ok:false,error:error.message || '暫時無法處理，請再試一次。'});
  }
}
/** Public actions return only what is needed for gameplay; all author actions are checked on the server. */
function handle_(data) {
  if (!data || typeof data.action !== 'string') throw new Error('操作無效。');
  const action = data.action;
  if (action === 'save') return save_(data);
  if (action === 'savePuzzle') return savePuzzle_(data);
  if (action === 'deletePuzzle') return deletePuzzle_(data);
  if (action === 'admin') {
    requireAuthor_(data.code);
    return Object.assign({ok:true},hydrateBank_(readBank_()));
  }
  const bank = readBank_();
  if (action === 'bank') return {ok:true,revision:bank.revision,puzzles:bank.puzzles.map(publicMeta_)};
  if (action === 'question' || action === 'unlock') {
    const p = bank.puzzles.find(x=>x.id===data.id);
    if (!p) throw new Error('這道題目已更新，請回到關主畫面重新選題。');
    if (action === 'question') return Object.assign({ok:true,question:p.question,questionImage:readImage_(p.questionImage)},publicMeta_(p));
    const answer = typeof data.answer==='string' && data.answer.length<=100 ? data.answer : '';
    const correct = !!answer.trim() && equal_(normalize_(answer),normalize_(p.password));
    return correct?{ok:true,correct:true,title:p.title,reward:p.reward,successImage:readImage_(p.successImage)}:{ok:true,correct:false};
  }
  throw new Error('不支援的操作。');
}
function readBank_() {
  const id = PropertiesService.getScriptProperties().getProperty('BANK_FILE_ID');
  if (!id) throw new Error('後台尚未初始化。請由作者執行 setup。');
  const raw = DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8');
  const bank = JSON.parse(raw);
  if (!bank || !Array.isArray(bank.puzzles) || !Number.isInteger(bank.revision)) throw new Error('題庫無法讀取。');
  return bank;
}
function publicMeta_(p) {
  return {id:p.id,title:p.title,count:p.count,grade:p.grade,numeric:/^\d+$/.test(p.password)};
}
function normalize_(s) { return String(s).trim().toUpperCase(); }
function equal_(a,b) {
  if(typeof a!=='string'||typeof b!=='string'||!b||a.length>128) return false;
  const da=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,a,Utilities.Charset.UTF_8);
  const db=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,b,Utilities.Charset.UTF_8);
  let diff=0;for(let i=0;i<da.length;i++)diff|=da[i]^db[i];return diff===0;
}
function requireAuthor_(code) {
  const expected=PropertiesService.getScriptProperties().getProperty('AUTHOR_CODE');
  if(!expected) throw new Error('作者通行碼尚未設定。');
  if(!equal_(code,expected)) throw new Error('作者通行碼不正確。');
}
// Only the server may create/read Drive references. Clients always send/receive data URLs.
function image_(v) {
  if(!v) return '';
  if(typeof v!=='string'||v.length>2800000||!/^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(v)) throw new Error('圖片格式錯誤或單張圖片過大。');
  return v;
}
function imagesFolder_() {
  const props=PropertiesService.getScriptProperties();
  const current=props.getProperty('IMAGE_FOLDER_ID');
  if(current) return DriveApp.getFolderById(current);
  const parents=DriveApp.getFileById(props.getProperty('BANK_FILE_ID')).getParents();
  if(!parents.hasNext()) throw new Error('找不到題庫資料夾。');
  const parent=parents.next();
  const found=parent.getFoldersByName('圖片');
  const folder=found.hasNext()?found.next():parent.createFolder('圖片');
  props.setProperty('IMAGE_FOLDER_ID',folder.getId());
  return folder;
}
function storeImage_(data,folder) {
  if(!data) return '';
  image_(data);
  const match=data.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
  const type=match[1], bytes=Utilities.base64Decode(match[2]), b=bytes.map(x=>(x+256)%256);
  const valid=type==='jpeg'?b[0]===255&&b[1]===216:
    type==='png'?[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x):
    b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80;
  if(!valid) throw new Error('圖片檔案格式不符，請重新上傳。');
  const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(x=>((x+256)%256).toString(16).padStart(2,'0')).join('');
  const filename=hash+'.'+(type==='jpeg'?'jpg':type);
  const files=folder.getFilesByName(filename);
  const file=files.hasNext()?files.next():folder.createFile(Utilities.newBlob(bytes,'image/'+type,filename));
  return {fileId:file.getId(),mime:'image/'+type,hash};
}
function readImage_(value) {
  if(!value) return '';
  if(typeof value==='string') return image_(value); // Compatibility with older banks.
  if(typeof value.fileId!=='string'||!/^image\/(jpeg|png|webp)$/.test(value.mime)||typeof value.hash!=='string') throw new Error('圖片索引無效。');
  const file=DriveApp.getFileById(value.fileId);
  return 'data:'+value.mime+';base64,'+Utilities.base64Encode(file.getBlob().getBytes());
}
function hydrateBank_(bank) {
  return {revision:bank.revision,puzzles:bank.puzzles.map(p=>Object.assign({},p,{questionImage:readImage_(p.questionImage),successImage:readImage_(p.successImage)}))};
}
function writeBank_(bank) {
  const json=JSON.stringify(bank);
  if(Utilities.newBlob(json).getBytes().length>MAX_BYTES_) throw new Error('題庫資料總量太大。');
  DriveApp.getFileById(PropertiesService.getScriptProperties().getProperty('BANK_FILE_ID')).setContent(json);
}
function validate_(puzzles) {
  if(!Array.isArray(puzzles)||puzzles.length>100) throw new Error('最多可設定 100 道題目。');
  const ids=new Set();
  return puzzles.map(p=>{
    if(!p||typeof p.id!=='string'||!p.id||p.id.length>100||ids.has(p.id)) throw new Error('題目識別碼無效。');
    ids.add(p.id);
    if(typeof p.title!=='string'||!p.title.trim()||p.title.length>60||typeof p.password!=='string'||!p.password.trim()||p.password.length>40) throw new Error('需填寫有效的名稱與密碼。');
    if(!COUNTS_.includes(String(p.count))||!GRADES_.includes(String(p.grade))) throw new Error('人數或年級設定不正確。');
    if(typeof p.question!=='string'||typeof p.reward!=='string'||p.question.length>4000||p.reward.length>4000) throw new Error('文字內容過長。');
    return {id:p.id,title:p.title.trim(),password:p.password.trim(),count:String(p.count),grade:String(p.grade),question:p.question,reward:p.reward,questionImage:image_(p.questionImage),successImage:image_(p.successImage)};
  });
}
function save_(data) {
  requireAuthor_(data.code);
  const puzzles=validate_(data.puzzles);
  const lock=LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const bank=readBank_();
    if(data.revision!==bank.revision) throw new Error('另一位作者已更新題庫，請重新進入作者工作室再修改。');
    const folder=imagesFolder_();
    const oldV={};bank.puzzles.forEach(p=>{oldV[p.id]=Number(p.v)||0});
    const stored=puzzles.map(p=>Object.assign({},p,{v:(oldV[p.id]||0)+1,questionImage:storeImage_(p.questionImage,folder),successImage:storeImage_(p.successImage,folder)}));
    const updated={revision:bank.revision+1,puzzles:stored};
    writeBank_(updated);
    // Client API remains compatible with existing editor and backup files.
    return {ok:true,revision:updated.revision,puzzles};
  } finally { lock.releaseLock(); }
}

/**
 * v3：逐題儲存。兩位作者改不同題目時都能存；改到同一題時，後存的人會被擋下，
 * 不會蓋掉前一位的修改。每題有自己的版本號 v，baseV 是作者打開這題時看到的版本號。
 */
function baseVersion_(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error('題目版本資訊不正確，請重新進入作者工作室。');
  return n;
}
function savePuzzle_(data) {
  requireAuthor_(data.code);
  const p = validate_([data.puzzle])[0];
  const baseV = baseVersion_(data.baseV);
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const bank = readBank_();
    const index = bank.puzzles.findIndex(x => x.id === p.id);
    const current = index < 0 ? null : bank.puzzles[index];
    if (current && (Number(current.v) || 0) !== baseV) throw new Error('這一題剛被另一位作者改過，你的修改沒有存進去。請按「載入最新題庫」看對方改了什麼，再重新修改。');
    if (!current && baseV !== null) throw new Error('這一題已被另一位作者刪除，你的修改沒有存進去。請按「載入最新題庫」。');
    if (!current && bank.puzzles.length >= 100) throw new Error('最多可設定 100 道題目。');
    const folder = imagesFolder_();
    const stored = Object.assign({}, p, {v: (current ? (Number(current.v) || 0) : 0) + 1, questionImage: storeImage_(p.questionImage, folder), successImage: storeImage_(p.successImage, folder)});
    if (current) bank.puzzles[index] = stored; else bank.puzzles.push(stored);
    bank.revision++;
    writeBank_(bank);
    return Object.assign({ok:true, savedId:p.id}, hydrateBank_(bank));
  } finally { lock.releaseLock(); }
}
function deletePuzzle_(data) {
  requireAuthor_(data.code);
  if (typeof data.id !== 'string' || !data.id) throw new Error('題目識別碼無效。');
  const baseV = baseVersion_(data.baseV);
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const bank = readBank_();
    const index = bank.puzzles.findIndex(x => x.id === data.id);
    if (index < 0) throw new Error('這一題已被另一位作者刪除。請按「載入最新題庫」。');
    if ((Number(bank.puzzles[index].v) || 0) !== baseV) throw new Error('這一題剛被另一位作者改過，沒有刪除。請按「載入最新題庫」再確認。');
    bank.puzzles.splice(index, 1);
    bank.revision++;
    writeBank_(bank);
    return Object.assign({ok:true}, hydrateBank_(bank));
  } finally { lock.releaseLock(); }
}
