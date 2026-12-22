const fold = (s: string) => s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").trim();
const reserved = new Set("muse nuvem estilo campanha jogos nemotron chat token game tokens prompts youtube mensagens revisao instagram claude conteudo agentes voz google modelos rotina video meta widget edicao som codigo leads limites motion skill sky skills agente maquina deepseek".split(" "));
const negative = new Set("nao nunca pare parar sair cancele cancelar stop descadastrar remover chega sem recuso".split(" "));
const ordinary = new Set("use meuse museu musa muro muda mesa mesmo case meta metade meio minha mete meto chato mais aqui voce quero link enviar manda gostei legal adorei obrigado obrigada ajuda quero".split(" "));
function near(a: string,b: string) {
  if (a===b) return true;
  if (b.length<4 || a.length<4 || Math.abs(a.length-b.length)>1 || reserved.has(a) || ordinary.has(a)) return false;
  let i=0;
  while(i<a.length && a[i]===b[i]) i++;
  if(a.length===b.length) {
    const swap=a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2);
    return swap || (a.slice(i+1)===b.slice(i+1) && (b.length>=5 || a[0]===b[0]));
  }
  const [long,short]=a.length>b.length?[a,b]:[b,a];
  return long.slice(i+1)===short.slice(i) && (b.length>=5 || long[i]===long[i-1]);
}
export function gmrKeywordMatch(text: string, keyword: string) {
  const key=fold(keyword), raw=fold(text);
  if(!key || raw.length>90 || /[@:/]/.test(raw)) return false;
  if(raw===key) return true;
  if(!reserved.has(key)) return false;
  const words=raw.match(/[\p{L}\p{N}]+/gu)??[];
  if(!words.length || words.some(w=>negative.has(w))) return false;
  const compact=words.join("");
  if(compact===key || (words.length===2 && words.every(w=>w===key))) return true;
  const request=words.join(" ").replace(/^(?:(?:oi|ola) )?(?:(?:eu )?quero(?: receber)?|me manda|manda|me envia|envia|pode mandar|pode enviar|gostaria de receber|gostaria do|preciso do)(?: (?:o|a))?(?: (?:guia|material|link|skill|pdf)(?: d[oa])?)? /,"").replace(/ (?:por favor|pfv|pf|por gentileza|obrigado|obrigada|por favor obrigado)$/,"");
  if ((key==="token" && request==="tokens") || (key==="tokens" && request==="token")) return true;
  return !request.includes(" ") && near(request,key);
}
export function resolveGmrKeyword(text: string, keywords: string[]) {
  const exact=keywords.find(k=>k.trim().normalize("NFKC").toLowerCase()===text.trim().normalize("NFKC").toLowerCase());
  if(exact) return exact;
  const matches=[...new Set(keywords.filter(k=>gmrKeywordMatch(text,k)))];
  return matches.length===1?matches[0]:null;
}
