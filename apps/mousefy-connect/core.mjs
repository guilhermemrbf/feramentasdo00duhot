export const suiteUrl="https://business.facebook.com/latest/home";
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const validUser=v=>typeof v==="string"&&/^[A-Za-z0-9._]{1,30}$/.test(v);
function fields(o,allowed){if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).some(k=>!allowed.includes(k)))throw Error("Formato inválido ou campo não permitido.");}
function url(v){if(typeof v!=="string"||v.length>2048)throw Error("Link inválido.");let u;try{u=new URL(v)}catch{throw Error("Use um link HTTPS válido.")}if(u.protocol!=="https:"||u.username||u.password)throw Error("Use HTTPS sem credenciais.");return u.href;}
export function parseBatch(raw,now=Date.now()){
 if(typeof raw!=="string"||raw.length>500000)throw Error("Lote muito grande.");
 const b=JSON.parse(raw);
 fields(b,["version","workspaceId","accountId","username","items"]);
 if(b.version!==1||!validId(b.workspaceId)||!validId(b.accountId)||!validUser(b.username)||!Array.isArray(b.items)||b.items.length<1||b.items.length>90)throw Error("Confira os dados da operação e use 1 a 90 Stories.");
 const ids=new Set(),slots=new Set();
 const items=b.items.map(i=>{
  fields(i,["id","workspaceId","accountId","mediaName","scheduledAt","link","title","x","y"]);
  if(!validId(i.id)||i.workspaceId!==b.workspaceId||i.accountId!==b.accountId||ids.has(i.id))throw Error("Conta divergente ou item duplicado.");ids.add(i.id);
  if(typeof i.mediaName!=="string"||!i.mediaName.trim()||i.mediaName.length>255||/[\u0000-\u001f\u007f]/.test(i.mediaName)||/[\\/]/.test(i.mediaName)||!/[.](jpg|jpeg|png|mp4|mov)$/i.test(i.mediaName))throw Error("Nome de mídia inválido.");
  if(typeof i.scheduledAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(i.scheduledAt))throw Error("Informe data, hora e fuso.");
  const [year,month,day,hour]=[i.scheduledAt.slice(0,4),i.scheduledAt.slice(5,7),i.scheduledAt.slice(8,10),i.scheduledAt.slice(11,13)].map(Number); const leap=year%4===0&&(year%100!==0||year%400===0); const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31]; if(month<1||month>12||day<1||day>days[month-1]||hour>23)throw Error("Data ou hora inválida."); const at=Date.parse(i.scheduledAt);if(!Number.isFinite(at)||at<=now)throw Error("Escolha um horário futuro.");
  const scheduledAt=new Date(at).toISOString();if(slots.has(scheduledAt))throw Error("Horário duplicado.");slots.add(scheduledAt);
  if(typeof i.title!=="string"||[...i.title].length>25||![i.x,i.y].every(x=>Number.isFinite(x)&&x>=0&&x<=100))throw Error("Use até 25 caracteres no título e confira a posição da figurinha.");
  return {id:i.id,workspaceId:b.workspaceId,accountId:b.accountId,mediaName:i.mediaName,scheduledAt,link:url(i.link),title:i.title,x:i.x,y:i.y,status:"pending"};
 });
 return {version:1,workspaceId:b.workspaceId,accountId:b.accountId,username:b.username,items};
}
function transition(b,id,user,from,to){
 if(!b||!validUser(user)||user.toLowerCase()!==b.username.toLowerCase())throw Error("Confirme o @ exato da conta.");
 const item=b.items.find(i=>i.id===id);if(!item||item.status!==from)throw Error("Item já registrado ou etapa inválida.");
 return {...b,items:b.items.map(i=>i.id===id?{...i,status:to}:i)};
}
export const markScheduled=(b,id,user)=>transition(b,id,user,"pending","scheduled-reported");
export function buildReceipt(batch) {
  const items = batch?.items.filter(({ status }) =>
    status === "scheduled-reported" || status === "published-reported");
  if (!items?.length) throw new Error("Registre um agendamento antes de exportar o comprovante.");
  const { version, workspaceId, accountId, username } = batch;
  return { kind: "mousefy-connect-receipt", version, workspaceId, accountId, username, items };
}
export function markPublished(b,id,user,linkChecked){if(linkChecked!==true)throw Error("Confira o link publicado primeiro.");return transition(b,id,user,"scheduled-reported","published-reported");}
export function demoBatch(now=Date.now()){const scheduledAt=new Date(Math.ceil((now+2*3600000)/60000)*60000).toISOString();return {version:1,workspaceId:"demo",accountId:"ig-demo",username:"perfil_teste",items:[{id:"teste-1",workspaceId:"demo",accountId:"ig-demo",mediaName:"mousefy-connect-teste.jpg",scheduledAt,link:"https://example.com/",title:"Teste Mousefy",x:50,y:75}]};}
