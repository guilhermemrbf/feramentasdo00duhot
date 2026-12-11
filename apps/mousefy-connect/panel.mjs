import {parseBatch,markScheduled,markPublished,buildReceipt,demoBatch,suiteUrl} from "./core.mjs";
const $=id=>document.getElementById(id);let batch=null,busy=false;
let deliveryKey = "";
let deliveries = {};
let legacyBatch = null;
function status(message){$("status").textContent=message;}
function current(){return batch?.items.find(i=>i.id===$("items").value);}
function localTime(i){return new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}).format(new Date(i.scheduledAt));}
function render(){
 $("manual-import").hidden=!!deliveryKey;
 $("deliveries").hidden=!Object.keys(deliveries).length;
 $("delivery-account").disabled=busy;
 $("delivery-clear").disabled=busy||!deliveryKey;
 $("queue").hidden=!batch;$("load").disabled=!!batch||busy;
 if(!batch)return;
 const previous=$("items").value;$("scope").textContent="@"+batch.username+" · Operação "+batch.workspaceId+" · "+batch.items.filter(i=>i.status!=="pending").length+"/"+batch.items.length+" registrados";
 $("items").replaceChildren(...batch.items.map(i=>{const o=document.createElement("option");o.value=i.id;o.textContent=i.mediaName+" — "+({"pending":"Pendente","scheduled-reported":"Agendamento informado","published-reported":"Publicação informada"}[i.status]);return o;}));
 if(batch.items.some(i=>i.id===previous))$("items").value=previous;
 const i=current();const rows=[["Mídia",i.mediaName],["Data/hora local",localTime(i)],["Fuso local",Intl.DateTimeFormat().resolvedOptions().timeZone],["Link",i.link],["Título",i.title],["Posição",i.x+"% horizontal / "+i.y+"% vertical"]];
 $("details").replaceChildren(...rows.flatMap(([k,v])=>{let dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=k;dd.textContent=v;return [dt,dd];}));
 $("scheduled").disabled=busy||i.status!=="pending";$("published").disabled=busy||i.status!=="scheduled-reported";
 $("receipt").disabled = busy || batch.items.every(({ status }) => status === "pending");
}
async function save(next){await chrome.storage.session.set({mousefyBatch:next});legacyBatch=next;batch=next;render();}
async function run(fn){if(busy)return;busy=true;render();try{await fn()}catch(e){status(String(e.message||e))}finally{busy=false;render()}}
$("demo").onclick=()=>{if(batch){status("Limpe a sessão antes de carregar outro lote.");return}$("json").value=JSON.stringify(demoBatch(),null,2);status("Troque perfil_teste pelo @ de teste autorizado antes de importar.");};
$("file").onchange=async()=>{try{if(batch)throw Error("Limpe a sessão primeiro.");const f=$("file").files[0];if(!f)return;if(f.size>500000)throw Error("Arquivo muito grande.");$("json").value=await f.text();}catch(e){status(e.message)}};
$("load").onclick=()=>run(async()=>{if(batch)throw Error("Lote já carregado. Limpe explicitamente antes de substituir.");const next=parseBatch($("json").value);await save(next);$("json").value="";$("file").value="";status("Lote importado. Nenhum Story foi enviado.");});
$("clear").onclick=()=>run(async()=>{if(batch&&!confirm("Limpar o lote e os registros locais? Isso não cancela nada na Meta."))return;await save(null);$("json").value="";$("file").value="";$("confirmuser").value="";$("checkscheduled").checked=false;$("checkpublished").checked=false;status("Sessão limpa. Nenhuma alteração na Meta.");});
$("items").onchange=()=>{$("confirmuser").value="";$("checkscheduled").checked=false;$("checkpublished").checked=false;render()};
for(const [id,read] of [["copylink",i=>i.link],["copytitle",i=>i.title],["copytime",localTime]])$(id).onclick=async()=>{try{await navigator.clipboard.writeText(read(current()));status("Copiado. Cole na Meta e confira os dados.")}catch{status("Não foi possível copiar. Selecione e copie o valor exibido.")}};
$("suite").onclick=()=>chrome.tabs.create({url:suiteUrl});
async function sendDelivery(kind, details = {}) {
  const response = await chrome.runtime.sendMessage({ channel: "delivery-panel", kind, ...details });
  if (!response?.ok) throw new Error(response?.error ?? "A fila da extensão não está disponível.");
  return response.value;
}
function updateDeliveries(state, key = deliveryKey || state.selected) {
  deliveries = state.batches;
  deliveryKey = Object.hasOwn(deliveries, key) ? key : state.selected;
  batch = deliveries[deliveryKey] ?? legacyBatch;
  $("delivery-account").replaceChildren(...Object.entries(deliveries).map(([value, item]) => new Option("@" + item.username + " · " + item.workspaceId, value)));
  $("delivery-account").value = deliveryKey;
  render();
}
function clearSelection() {
  $("confirmuser").value = "";
  $("checkscheduled").checked = false;
  $("checkpublished").checked = false;
}
$("delivery-account").onchange = (event) => {
  clearSelection();
  status("");
  updateDeliveries({ batches: deliveries, selected: event.target.value }, event.target.value);
};
$("delivery-clear").onclick = () => run(async () => {
  if (!confirm("Remover este lote local? Exporte ou busque as confirmações antes. Agendamentos na Meta continuam ativos.")) return;
  clearSelection();
  updateDeliveries(await sendDelivery("clear", { key: deliveryKey }));
  status("Lote removido deste Chrome.");
});
async function recordDelivery(kind, linkChecked) {
  const details = { key: deliveryKey, itemId: current().id, username: $("confirmuser").value.trim(), linkChecked };
  if (deliveryKey) {
    updateDeliveries(await sendDelivery(kind, details));
  } else {
    await save(kind === "scheduled" ? markScheduled(batch, details.itemId, details.username) : markPublished(batch, details.itemId, details.username, linkChecked));
  }
}
$("scheduled").onclick=()=>run(async()=>{if(!$("checkscheduled").checked)throw Error("Confirme o agendamento na Meta.");await recordDelivery("scheduled");$("checkscheduled").checked=false;status("Agendamento informado pelo operador.");});
$("published").onclick=()=>run(async()=>{await recordDelivery("published",$("checkpublished").checked);$("checkpublished").checked=false;status("Publicação informada pelo operador.");});
$("receipt").onclick = () => run(async () => {
  const receipt = buildReceipt(batch);
  const url = URL.createObjectURL(new Blob([JSON.stringify(receipt)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "mousefy-connect-confirmacao.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status("Comprovante exportado. Importe em Stories, na agenda do Automatic Post.");
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.mousefyConnectDeliveries?.newValue) return;
  const state = changes.mousefyConnectDeliveries.newValue;
  if (deliveryKey && !Object.hasOwn(state.batches, deliveryKey)) clearSelection();
  updateDeliveries(state);
});
try{const data=await chrome.storage.session.get("mousefyBatch");legacyBatch=data.mousefyBatch||null;updateDeliveries(await sendDelivery("read"))}catch(e){status("Falha ao carregar sessão: "+e.message)}

$("enable-meta-pilot").onclick = async () => {
  const origins = ["https://business.facebook.com/*"];
  try {
    const granted = await chrome.permissions.request({ origins });
    status(granted ? "Business Suite autorizado neste Chrome." : "A autorização do Business Suite ficou pendente.");
  } catch {
    status("O Chrome não liberou a permissão. Confira as configurações da extensão.");
  }
};
