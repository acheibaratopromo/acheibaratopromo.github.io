/* Central Achei Barato! — painel do robô de ofertas (PWA).
   Fala direto com o repositório do robô pela API do GitHub, com a chave guardada só neste aparelho.
   Lê:   central/estado.json, central/fila.json (escritos pelo robô)
   Grava: central/config.json, central/agenda.json, central/fila_acoes.json (lidos pelo robô) */
"use strict";
const REPO = "acheibaratopromo/robo-ofertas";
const API = "https://api.github.com/repos/" + REPO;
const SITE = "https://acheibaratopromo.github.io";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const guardado = (k, p) => { try { return JSON.parse(localStorage.getItem(k)) ?? p; } catch { return p; } };
const guardar = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const real = (v) => "R$ " + Number(v || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const dataBR = (iso, hora = true) => iso ? new Date(iso).toLocaleString("pt-BR", hora ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" }) : "—";
const hojeISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const NICHOS = ["Ferramentas", "Notebooks e tablets", "Decoração de Natal", "Eletrodomésticos e móveis", "Beleza e cuidados pessoais",
  "Moda e calçados", "Utensílios para casa", "Petshop", "Cápsulas de café", "Casa inteligente e segurança"];
const LOJAS = ["Shopee", "Mercado Livre", "Amazon", "AliExpress"];
const CHAVE_LOJA = { Shopee: "Shopee", ML: "Mercado Livre", Amazon: "Amazon", AliExpress: "AliExpress" };
const PADRAO = {
  ativo: true, horarios: [9, 12, 15, 18, 21], ofertas_por_rodada: 8, intervalo_min: 30, intervalo_max: 90,
  whatsapp_por_rodada: 3, hora_bomba: 21, desconto_minimo: 30, vendas_minimas: 100, preco_minimo: 10, preco_maximo: 500,
  max_por_nicho: 2, nichos_desligados: [], palavras_proibidas: [], palavras_permitidas: [],
  canais: { telegram: true, whatsapp: true, instagram: true, catalogo: true }, grupos_whatsapp: [], templates: {}, cupons: {},
  site_grupo: { links: [], pixel: "" }, ia: false, ia_modelo: "opus", cupons_regras: [], mix_lojas: {},
  datas_especiais: true, horarios_auto: false, ia_curadoria: true, assistente: true,
};
const TEMPLATE_PADRAO = "{chamada}\n\n*{nome}*\n{frase}\n{selo}\n\n[[❌ De: ~{de}~]]\n✅ Por: *{por}*[[  (-{desconto}%)]]\n🎟️ Cupom: *{cupom}*\n\n🛒 Compre aqui: {link}\n\n_Preço pode mudar a qualquer momento._";

// ------------------------------------------------------------------ dados (GitHub)
const D = { estado: {}, fila: [], config: null, agenda: [], acoes: {}, sha: {}, runs: [] };

async function gh(caminho, metodo = "GET", corpo) {
  const token = guardado("token", "");
  if (!token) throw new Error("Configure a chave de acesso em Configurações.");
  const r = await fetch(API + caminho, {
    method: metodo, cache: "no-store",
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 404 && metodo === "GET") return null;
  if (!r.ok) {
    const t = await r.text();
    const e = new Error(r.status === 401 ? "Chave inválida ou vencida." : r.status === 403 ? "A chave não tem permissão (Actions e Contents: leitura e escrita)." : r.status === 409 ? "conflito" : "GitHub " + r.status + ": " + t.slice(0, 120));
    e.status = r.status; throw e;
  }
  return r.status === 204 ? null : r.json();
}
const b64dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), c => c.charCodeAt(0)));
const b64enc = (s) => { const b = new TextEncoder().encode(s); let t = ""; b.forEach(x => t += String.fromCharCode(x)); return btoa(t); };

async function lerArq(caminho, padrao) {
  const r = await gh("/contents/" + caminho + "?ref=main");
  if (!r) { delete D.sha[caminho]; return padrao; }
  D.sha[caminho] = r.sha;
  let txt = r.content ? b64dec(r.content) : "";
  if (!r.content && r.sha) txt = b64dec((await gh("/git/blobs/" + r.sha)).content || "");  // arquivo grande (> 1 MB)
  try { return JSON.parse(txt); } catch { return padrao; }
}
async function gravarArq(caminho, dados, msg, tentativa = 0) {
  try {
    const corpo = { message: msg + " (painel)", content: b64enc(JSON.stringify(dados, null, 1)), branch: "main" };
    if (D.sha[caminho]) corpo.sha = D.sha[caminho];
    const r = await gh("/contents/" + caminho, "PUT", corpo);
    D.sha[caminho] = r.content.sha;
  } catch (e) {
    if ((e.status === 409 || e.status === 422) && tentativa < 2) {  // o robô salvou junto: pega a versão nova e tenta de novo
      await lerArq(caminho, null);
      return gravarArq(caminho, dados, msg, tentativa + 1);
    }
    throw e;
  }
}
async function carregar(tudo = true) {
  const [estado, fila, config, agenda, acoes] = await Promise.all([
    lerArq("central/estado.json", {}), lerArq("central/fila.json", []),
    tudo || !D.config ? lerArq("central/config.json", {}) : D.config,
    tudo ? lerArq("central/agenda.json", []) : D.agenda, tudo ? lerArq("central/fila_acoes.json", {}) : D.acoes]);
  D.estado = estado || {}; D.fila = fila || []; D.agenda = agenda || []; D.acoes = acoes || {};
  D.config = mesclar(PADRAO, config || {});
  carregarRodadas();
}
function mesclar(a, b) {
  const r = JSON.parse(JSON.stringify(a));
  for (const [k, v] of Object.entries(b || {})) r[k] = (v && typeof v === "object" && !Array.isArray(v) && r[k] && typeof r[k] === "object") ? { ...r[k], ...v } : v;
  return r;
}
async function salvarConfig(parcial, msg = "Configurações") {
  D.config = mesclar(D.config, parcial);
  await gravarArq("central/config.json", D.config, msg);
  avisar("✅ Salvo! Vale a partir da próxima rodada.");
}
const NOME_MODO = { auto: "Automática", ofertas: "Rodada pedida", link: "Oferta enviada por você", top10: "Top 10 da semana", ligar: "Robô ligado", pausar: "Robô pausado", relatorio: "Relatório" };
async function carregarRodadas() {
  try {
    if (D.config.servidor) {   // rodadas feitas no servidor 24h (central/rodadas.json)
      const lista = (await lerArq("central/rodadas.json", [])) || [];
      D.runs = lista.filter(x => x.modo !== "auto-nada").map(x => ({ event: "servidor", nome: NOME_MODO[x.modo] || x.modo, status: "completed",
        conclusion: x.ok ? "success" : "failure", created_at: x.inicio, run_started_at: x.inicio, updated_at: x.fim, publicadas: x.publicadas, erro: x.erro }));
      const s = $("#status-robo"), ult = D.runs[0], ultQualquer = lista[0];
      const parado = ultQualquer && (Date.now() - new Date(ultQualquer.fim)) > 3 * 3600e3 && new Date().getHours() >= 8;
      if (!D.config.ativo) { s.className = "pilula erro"; s.textContent = "⏸ Robô pausado"; }
      else if (parado) { s.className = "pilula erro"; s.textContent = "⚠️ Servidor sem rodar há 3 h"; }
      else if (ult && ult.conclusion === "failure") { s.className = "pilula erro"; s.textContent = "⚠️ Última rodada falhou"; }
      else { s.className = "pilula ok"; s.textContent = "● Servidor ligado"; }
      if (rotaAtual() === "dashboard") desenharRodadas();
      return;
    }
    const r = await gh("/actions/workflows/robo.yml/runs?per_page=30");
    D.runs = (r && r.workflow_runs) || [];
    const ult = D.runs.find(x => x.conclusion !== "skipped" && !(x.event === "schedule" && x.conclusion === "success" && x.run_started_at && (new Date(x.updated_at) - new Date(x.run_started_at)) < 45000));
    const s = $("#status-robo");
    if (!D.config.ativo) { s.className = "pilula erro"; s.textContent = "⏸ Robô pausado"; }
    else if (D.runs.some(x => x.status !== "completed")) { s.className = "pilula vai"; s.textContent = "🔄 Robô trabalhando"; }
    else if (ult && ult.conclusion === "failure") { s.className = "pilula erro"; s.textContent = "⚠️ Última rodada falhou"; }
    else { s.className = "pilula ok"; s.textContent = "● Robô ligado"; }
    if (rotaAtual() === "dashboard") desenharRodadas();
  } catch { /* sem rede */ }
}
async function disparar(inputs) {
  if (D.config.servidor) {   // servidor 24h: o vigia pega o pedido no GitHub em até ~15 s
    const id = Date.now().toString(36);
    await gh("/contents/central/pedidos/" + id + ".json", "PUT", { message: "Pedido do painel " + id, branch: "main",
      content: b64enc(JSON.stringify({ id, modo: inputs.modo, pedido: inputs.pedido ? JSON.parse(inputs.pedido) : null })) });
    return;
  }
  await gh("/actions/workflows/robo.yml/dispatches", "POST", { ref: "main", inputs });
  setTimeout(carregarRodadas, 6000);
}

// ------------------------------------------------------------------ utilidades de tela
function avisar(t, erro = false) {
  const a = $("#aviso"); a.textContent = t; a.className = "ver" + (erro ? " erro" : "");
  clearTimeout(avisar.t); avisar.t = setTimeout(() => a.className = "", 3200);
}
async function tentar(fn, bt) {
  if (bt) bt.disabled = true;
  try { await fn(); } catch (e) { avisar("❌ " + e.message, true); } finally { if (bt) bt.disabled = false; }
}
const troca = (id, on) => `<label class="troca"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span></span></label>`;
const lojaTag = (l) => `<span class="loja ${esc((l || "").split(" ")[0])}">${esc(l || "Oferta")}</span>`;
const precoNum = (t) => { t = String(t || "").replace(/R\$|\s/g, ""); if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); const n = parseFloat(t); return isNaN(n) ? 0 : n; };
const precoTxt = (n) => n ? n.toFixed(2).replace(".", ",") : "";

// ------------------------------------------------------------------ rotas
const ICONES = {   // ícones de traço (desenho próprio), cor vem do texto
  dashboard: '<rect x="3" y="3" width="7" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/>',
  enviar: '<path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
  fila: '<path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  agenda: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  grupos: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-1a6 6 0 0 1 12 0v1"/><path d="M16 3.5a4 4 0 0 1 0 7"/><path d="M22 21v-1a6 6 0 0 0-4-5.6"/>',
  site: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20"/>',
  cupons: '<path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4z"/><path d="M14 5v2M14 11v2M14 17v2"/>',
  comissoes: '<path d="M12 2v20"/><path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  envios: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
  membros: '<path d="M3 3v18h18"/><path d="M8 17v-6M13 17V7M18 17v-4"/>',
  ritmo: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filtros: '<path d="M3 4h18l-7 8v6l-4 2v-8z"/>',
  templates: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  config: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
};
const icone = (n) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[n] || ""}</svg>`;
const ROTAS = [
  ["dashboard", "Dashboard"], ["enviar", "Enviar oferta"], ["fila", "Fila de ofertas"], ["agenda", "Agendamentos"],
  ["grupos", "Grupos e canais"], ["site", "Site do grupo"], ["cupons", "Meus cupons"],
  ["", "Relatórios"],
  ["comissoes", "Comissões"], ["envios", "Envios"], ["membros", "Monitor de membros"],
  ["", "Configurações"],
  ["ritmo", "Ritmo de envio"], ["filtros", "Filtros e nichos"], ["templates", "Templates"], ["config", "Configurações"],
];
const rotaAtual = () => (location.hash.slice(1).split("?")[0] || "dashboard");
function desenharMenu() {
  const r = rotaAtual();
  $("#nav").innerHTML = ROTAS.map(x => x[0] === "" ? `<div class="sec">${x[1]}</div>` :
    `<a href="#${x[0]}" class="${r === x[0] ? "on" : ""}" title="${x[1]}">${icone(x[0])}<span class="txt">${x[1]}</span>${x[0] === "fila" && D.fila.length ? `<span class="n">${D.fila.length}</span>` : ""}</a>`).join("");
}
const TELAS = {};
async function abrir() {
  document.body.classList.remove("menu-aberto");
  desenharMenu();
  if (!guardado("token", "") && rotaAtual() !== "config") { location.hash = "config"; return; }
  const fn = TELAS[rotaAtual()] || TELAS.dashboard;
  $("#tela").innerHTML = "";
  try { await fn($("#tela")); } catch (e) { $("#tela").innerHTML = `<div class="card vazio">❌ ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", abrir);
document.body.classList.toggle("recolhido", guardado("recolhido", false));
$("#bt-recolher").onclick = () => { const v = !document.body.classList.contains("recolhido"); document.body.classList.toggle("recolhido", v); guardar("recolhido", v); };
$("#bt-menu").onclick = () => document.body.classList.add("menu-aberto");
$("#fundo-menu").onclick = () => document.body.classList.remove("menu-aberto");
// Atualizar: busca os dados de novo e, se houver versão nova do painel, recarrega a página.
let atualizando = false;
async function atualizarTudo() {
  if (atualizando) return;
  atualizando = true; $("#bt-atualizar").classList.add("girando");
  try {
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) { await reg.update().catch(() => {}); if (reg.waiting || reg.installing) { location.reload(); return; } }
    await carregar(); await abrir(); avisar("✅ Atualizado");
  } catch (e) { avisar("❌ " + e.message, true); }
  finally { atualizando = false; $("#bt-atualizar").classList.remove("girando"); }
}
$("#bt-atualizar").onclick = atualizarTudo;
// Celular: puxar a tela para baixo (no topo da página) atualiza.
(() => {
  const ind = $("#puxar"), LIMITE = 80;
  let y0 = null, dist = 0;
  const pos = (d) => { ind.style.transition = "none"; ind.style.opacity = Math.min(d / LIMITE, 1); ind.style.transform = `translateY(${Math.min(d, LIMITE) - 60}px) rotate(${d * 3}deg)`; ind.classList.toggle("pronto", d >= LIMITE); };
  const sumir = () => { ind.style.transition = "transform .25s, opacity .25s"; ind.style.opacity = 0; ind.style.transform = "translateY(-60px)"; ind.classList.remove("pronto", "girando"); };
  window.addEventListener("touchstart", (e) => {
    y0 = (window.scrollY <= 0 && !document.body.classList.contains("menu-aberto") && e.touches.length === 1) ? e.touches[0].clientY : null; dist = 0;
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dist = (e.touches[0].clientY - y0) * 0.55;
    if (dist <= 0 || window.scrollY > 0) { dist = 0; return pos(0); }
    pos(dist);
  }, { passive: true });
  window.addEventListener("touchend", async () => {
    if (y0 === null) return;
    y0 = null;
    if (dist < LIMITE) return sumir();
    ind.style.transition = "transform .2s"; ind.style.transform = `translateY(${LIMITE - 60}px)`; ind.classList.add("girando");
    if (navigator.vibrate) navigator.vibrate(10);
    await atualizarTudo(); sumir();
  });
})();
$("#busca").addEventListener("keydown", (e) => { if (e.key === "Enter") irEnviar(e.target.value); });
$("#busca").addEventListener("paste", (e) => setTimeout(() => irEnviar(e.target.value), 50));
function irEnviar(texto) {
  if (!/https?:\/\//.test(texto)) return;
  sessionStorage.setItem("enviar_texto", texto); $("#busca").value = "";
  if (rotaAtual() === "enviar") abrir(); else location.hash = "enviar";
}

// ------------------------------------------------------------------ DASHBOARD
TELAS.dashboard = async (el) => {
  const e = D.estado, c = D.config;
  const serie = e.serie || [];
  const hoje = serie.length ? serie[serie.length - 1].enviadas : 0;
  const semana = serie.slice(-7).reduce((a, x) => a + x.enviadas, 0);
  const mem = Object.entries(e.membros || {});
  const wa = mem.filter(([k]) => k !== "telegram").map(([, v]) => v.dias[v.dias.length - 1] || {});
  const waTotal = wa.reduce((a, d) => a + (d.total || 0), 0);
  const waSaldo = wa.reduce((a, d) => a + (d.data === hojeISO() ? (d.entraram || 0) - (d.sairam || 0) : 0), 0);
  const tg = (e.membros || {}).telegram; const tgD = tg ? tg.dias[tg.dias.length - 1] : null;
  const max = Math.max(1, ...serie.map(x => x.enviadas));
  const prox = proximoHorario(c);
  el.innerHTML = `
  <div class="linha entre"><div><h1>Dashboard</h1><p class="sub">Atualizado ${dataBR(e.atualizado)} • próxima rodada: <b>${prox}</b></p></div>
    <div class="linha"><button class="bt leve" id="bt-pausar">${c.ativo ? "⏸ Pausar robô" : "▶️ Ligar robô"}</button><button class="bt" id="bt-rodar">⚡ Rodar ofertas agora</button></div></div>
  <div class="grade g4">
    <div class="card"><div class="rot">Ofertas hoje</div><div class="num">${hoje}</div></div>
    <div class="card"><div class="rot">Últimos 7 dias</div><div class="num">${semana}</div></div>
    <div class="card"><div class="rot">Membros no WhatsApp</div><div class="num">${waTotal || "—"}${waSaldo ? `<small class="${waSaldo > 0 ? "mais" : "menos"}">${waSaldo > 0 ? "+" : ""}${waSaldo} hoje</small>` : ""}</div></div>
    <div class="card"><div class="rot">Inscritos no Telegram</div><div class="num">${tgD ? tgD.total : "—"}${tgD && (tgD.entraram || tgD.sairam) ? `<small class="${tgD.entraram >= tgD.sairam ? "mais" : "menos"}">${tgD.entraram - tgD.sairam >= 0 ? "+" : ""}${tgD.entraram - tgD.sairam} hoje</small>` : ""}</div></div>
  </div><div class="esp"></div>
  <div class="grade g2 quebra">
    <div class="card"><h2>Ofertas enviadas por dia</h2>
      <div class="barras">${serie.map(x => `<div><b>${x.enviadas || ""}</b><i style="height:${Math.round(x.enviadas / max * 100)}%"></i><small>${x.data.slice(8)}</small></div>`).join("") || '<div class="vazio">Sem dados ainda.</div>'}</div></div>
    <div class="card"><h2>Lojas na semana</h2>${Object.entries(e.lojas_semana || {}).sort((a, b) => b[1] - a[1]).map(([l, n]) =>
      `<div class="item"><div class="corpo">${lojaTag(l)}</div><b>${n}</b></div>`).join("") || '<div class="vazio">Sem dados ainda.</div>'}
      <div class="esp"></div><div class="linha entre"><span class="rot">Na fila esperando a vez</span><a href="#fila"><b>${D.fila.length} ofertas →</b></a></div></div>
  </div><div class="esp"></div>
  <div class="grade g2 quebra">
    <div class="card"><h2>Rodadas do robô</h2><div id="rodadas"><div class="vazio">Carregando…</div></div></div>
    <div class="card"><h2>Últimos envios</h2>${(e.envios || []).slice(0, 6).map(itemEnvio).join("") || '<div class="vazio">Nada enviado ainda.</div>'}
      <a href="#envios">Ver todos →</a></div>
  </div>`;
  $("#bt-rodar").onclick = (ev) => tentar(async () => { await disparar({ modo: "ofertas" }); avisar("⚡ Rodada pedida! Começa em instantes."); }, ev.currentTarget);
  $("#bt-pausar").onclick = (ev) => tentar(async () => { await salvarConfig({ ativo: !c.ativo }, c.ativo ? "Robô pausado" : "Robô ligado"); abrir(); carregarRodadas(); }, ev.currentTarget);
  desenharRodadas();
};
function proximoHorario(c) {
  if (!c.ativo) return "robô pausado";
  const h = new Date().getHours(); const hs = [...c.horarios].map(Number).sort((a, b) => a - b);
  const n = hs.find(x => x > h); return n !== undefined ? `hoje às ${n}h` : hs.length ? `amanhã às ${hs[0]}h` : "sem horários";
}
const NOME_RODADA = { schedule: "Automática", workflow_dispatch: "Pedida no painel" };
function desenharRodadas() {
  const el = $("#rodadas"); if (!el) return;
  const uteis = D.runs.filter(x => !(x.event === "schedule" && x.conclusion === "success" && (new Date(x.updated_at) - new Date(x.run_started_at || x.created_at)) < 45000));
  el.innerHTML = uteis.slice(0, 7).map(x => {
    const st = x.status !== "completed" ? ['vai', 'Rodando'] : x.conclusion === "success" ? ['ok', 'OK'] : x.conclusion === "cancelled" ? ['', 'Cancelada'] : ['erro', 'Falhou'];
    const min = Math.max(1, Math.round((new Date(x.updated_at) - new Date(x.run_started_at || x.created_at)) / 60000));
    const extra = x.publicadas ? ` • ${x.publicadas} oferta(s)` : "";
    return `<div class="item"><div class="corpo"><div class="t">${x.nome || NOME_RODADA[x.event] || x.event}</div><div class="d" title="${esc(x.erro || "")}">${dataBR(x.created_at)} • ${min} min${extra}</div></div><span class="pilula ${st[0]}">${st[1]}</span></div>`;
  }).join("") || '<div class="vazio">Nenhuma rodada ainda.</div>';
}
const itemEnvio = (p) => `<div class="item"><img class="foto" loading="lazy" src="${esc(p.imagem && p.imagem.startsWith("http") ? p.imagem : SITE + "/fotos/" + p.numero + ".jpg")}" onerror="this.src='icone-192.png'">
  <div class="corpo"><div class="t">${esc(p.nome)}</div><div class="d">Nº ${p.numero} • ${lojaTag(p.fonte)} • ${real(p.preco)}${p.desconto ? ` (-${Math.round(p.desconto)}%)` : ""} • ${dataBR(p.postado_em)}</div></div>
  <a class="bt mini leve" href="${esc(p.link)}" target="_blank" rel="noopener">Abrir</a></div>`;

// ------------------------------------------------------------------ ENVIAR OFERTA
function lojaDe(link) {
  const h = (link.match(/^https?:\/\/([^/?#]+)/i) || [, ""])[1].toLowerCase();
  if (/shopee|shope\.ee/.test(h)) return "Shopee";
  if (/amazon\.|amzn\.|^a\.co$/.test(h)) return "Amazon";
  if (/mercadoli[vb]re|meli\./.test(h)) return "ML";
  if (/aliexpress|s\.click\.ali/.test(h)) return "AliExpress";
  return "";
}
function lerTexto(texto) {
  const link = (texto.match(/https?:\/\/\S+/) || [""])[0];
  let resto = texto.replace(link, " ").replace(/\d+\s*%\s*(de\s+)?(desconto|off)/gi, " ").replace(/compre na (shopee|amazon|aliexpress)[^\n]*/gi, " ")
    .replace(/(olha o que eu encontrei|encontrei|vi)\s+(isso\s+)?(no|na)\s+(mercado livre|amazon|shopee|aliexpress)\s*[:!.-]?/gi, " ");
  const PRECO = /(?:r\$\s*|\bde\s+(?:r\$\s*)?|\bpor\s+(?:r\$\s*)?)(\d[\d.]*(?:,\d{1,2})?)|(\d[\d.]*,\d{2})/gi;
  const precos = [...resto.matchAll(PRECO)].map(m => precoNum(m[1] || m[2])).filter(v => v > 0);
  let nome = resto.replace(PRECO, " ").split("\n").map(l => l.replace(/\b(de|por)\s*$/i, "").replace(/^[\s|:–-]+|[\s|:–-]+$/g, "")).find(l => /[a-zà-ÿ]{2,}.*[a-zà-ÿ0-9]{2,}/i.test(l)) || "";
  nome = nome.replace(/^(olha o que eu encontrei( para você| pra você)?!?|confira( este produto)?:?|veja (só|isso):?|encontrei (isso|este produto)[^!:.]*[!:.]?)\s*/i, "")
    .replace(/\s*[-–]?\s*(no|na) (mercado livre|amazon|shopee|aliexpress)\.?.*$/i, "").replace(/\s*(entra aqui|compre aqui|acesse)\s*:?\s*$/i, "")
    .replace(/^[\s|:–.-]+|[\s|:–.-]+$/g, "").trim();
  const ult = precos.slice(-2);
  return { link, nome, por: ult.length ? Math.min(...ult) : 0, de: ult.length > 1 ? Math.max(...ult) : 0 };
}
async function reduzirFoto(f) {
  const img = await createImageBitmap(f);
  const k = Math.min(1, 1080 / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
}
const blobB64 = (blob) => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(",")[1]); fr.readAsDataURL(blob); });
function cupomDaLoja(loja) { return (D.config.cupons || {})[CHAVE_LOJA[loja]] || guardado("cupons", {})[loja] || ""; }

TELAS.enviar = async (el) => {
  const inicial = sessionStorage.getItem("enviar_texto") || ""; sessionStorage.removeItem("enviar_texto");
  el.innerHTML = `<h1>Enviar oferta</h1><p class="sub">Cole o link ou o texto do botão “Compartilhar” do app da loja. O robô publica em poucos minutos.</p>
  <div class="grade g2 quebra"><div class="card">
    <label>Link ou texto do Compartilhar</label>
    <textarea id="texto" placeholder="Cole aqui (link + nome + preço)">${esc(inicial)}</textarea>
    <button class="bt mini leve" id="bt-colar" style="margin-top:8px">📋 Colar</button>
    <div id="det" class="esconde">
      <div class="linha" style="margin-top:14px"><span id="tag-loja"></span><span id="av-loja" class="rot"></span></div>
      <label>Nome do produto</label><input id="nome">
      <div class="campos"><div><label>De (R$)</label><input id="de" inputmode="decimal" placeholder="opcional"></div>
        <div><label>Por (R$)</label><input id="por" inputmode="decimal"></div>
        <div><label>Cupom</label><input id="cupom" placeholder="opcional"></div></div>
      <label>Foto</label><div class="linha"><img id="previa" class="foto esconde"><input id="foto" type="file" accept="image/*" class="esconde">
        <button class="bt leve" id="bt-foto">📷 Escolher foto</button><span id="av-foto" class="rot"></span></div>
      <label>Quando</label><div class="chips" id="quando"><span class="chip on" data-v="agora">Agora</span><span class="chip" data-v="depois">Agendar</span></div>
      <div id="agendar" class="campos esconde"><div><label>Dia</label><input id="ag-dia" type="date"></div><div><label>Hora</label><select id="ag-hora"></select></div></div>
    </div>
    <button class="bt cheio" id="bt-enviar" disabled>🚀 Mandar para o robô</button>
  </div>
  <div class="card"><h2>Prévia no grupo</h2><div class="conversa"><div class="balao" id="previa-msg">A mensagem aparece aqui.</div></div>
    <p class="rot" style="margin-top:10px"><b>Mercado Livre:</b> use o link <code>meli.la</code> da barra de afiliados. <b>Shopee:</b> o robô completa com o feed. <b>Amazon:</b> sua tag entra sozinha.</p></div></div>`;
  let foto = null, quando = "agora";
  const horas = $("#ag-hora"); for (let h = 7; h <= 23; h++) horas.insertAdjacentHTML("beforeend", `<option value="${h}">${h}:00</option>`);
  $("#ag-dia").value = hojeISO(); horas.value = Math.min(23, new Date().getHours() + 1);
  const mexeu = new Set(); ["nome", "de", "por", "cupom"].forEach(i => $("#" + i).addEventListener("input", () => { mexeu.add(i); previa(); }));
  function atualizar() {
    const d = lerTexto($("#texto").value), loja = lojaDe(d.link);
    $("#det").classList.toggle("esconde", !d.link); $("#bt-enviar").disabled = !d.link;
    $("#tag-loja").innerHTML = lojaTag(CHAVE_LOJA[loja] || "Outra loja");
    $("#av-loja").textContent = { ML: d.link.includes("meli.la") ? "" : "⚠️ use o link meli.la de afiliado", Shopee: "o robô completa com o feed da Shopee", Amazon: "sua tag de afiliado entra sozinha" }[loja] || "";
    if (!mexeu.has("nome")) $("#nome").value = d.nome;
    if (!mexeu.has("por")) $("#por").value = precoTxt(d.por);
    if (!mexeu.has("de")) $("#de").value = d.de > d.por ? precoTxt(d.de) : "";
    if (!mexeu.has("cupom")) $("#cupom").value = cupomDaLoja(loja);
    previa();
  }
  function previa() {
    const d = lerTexto($("#texto").value); if (!d.link) return;
    const p = { nome: $("#nome").value || "Nome do produto", preco: precoNum($("#por").value), preco_original: precoNum($("#de").value), cupom: $("#cupom").value, link: d.link, fonte: CHAVE_LOJA[lojaDe(d.link)] || "Oferta", numero: (D.estado.envios?.[0]?.numero || 0) + 1 };
    p.preco_original = Math.max(p.preco_original, p.preco); p.desconto = p.preco_original > p.preco ? Math.round((1 - p.preco / p.preco_original) * 100) : 0;
    $("#previa-msg").innerHTML = (foto ? `<img src="${URL.createObjectURL(foto)}">` : "") + formatarWA(renderizar(templateDe(p.fonte), p)) + `<span class="hora">${new Date().toTimeString().slice(0, 5)} ✓✓</span>`;
  }
  $("#texto").addEventListener("input", atualizar);
  $("#bt-colar").onclick = async () => { try { $("#texto").value = await navigator.clipboard.readText(); atualizar(); } catch { avisar("Toque e segure no campo e escolha Colar."); } };
  $("#bt-foto").onclick = () => $("#foto").click();
  $("#foto").onchange = async () => { const f = $("#foto").files[0]; if (!f) return; foto = await reduzirFoto(f); $("#previa").src = URL.createObjectURL(foto); $("#previa").classList.remove("esconde"); $("#av-foto").textContent = Math.round(foto.size / 1024) + " KB"; previa(); };
  $$("#quando .chip").forEach(c => c.onclick = () => { quando = c.dataset.v; $$("#quando .chip").forEach(x => x.classList.toggle("on", x === c)); $("#agendar").classList.toggle("esconde", quando !== "depois"); $("#bt-enviar").textContent = quando === "depois" ? "⏰ Agendar oferta" : "🚀 Mandar para o robô"; });
  $("#bt-enviar").onclick = (ev) => tentar(async () => {
    const d = lerTexto($("#texto").value), loja = lojaDe(d.link);
    const nome = $("#nome").value.trim(), por = $("#por").value.trim();
    if (loja !== "Shopee" && (!nome || !precoNum(por))) throw new Error("Preencha o nome e o preço (Por).");
    const id = Date.now().toString(36);
    const pedido = { id, link: d.link, texto: $("#texto").value.slice(0, 1500), nome, por, de: $("#de").value.trim(), cupom: $("#cupom").value.trim() };
    if (foto) { pedido.foto = "entrada/" + id + ".jpg"; await gh("/contents/" + pedido.foto, "PUT", { message: "Foto do painel " + id, content: await blobB64(foto), branch: "main" }); }
    if (quando === "depois") {
      D.agenda = (await lerArq("central/agenda.json", [])) || [];
      D.agenda.push({ id: "ag" + id, tipo: "oferta", titulo: nome || d.link, quando: $("#ag-dia").value + "T" + String($("#ag-hora").value).padStart(2, "0") + ":00", pedido, ativo: true });
      await gravarArq("central/agenda.json", D.agenda, "Agendamento"); avisar("⏰ Oferta agendada!"); location.hash = "agenda"; return;
    }
    await disparar({ modo: "link", quantidade: "1", pedido: JSON.stringify(pedido) });
    const hist = guardado("hist", []); hist.unshift({ id, nome: nome || d.link, loja: CHAVE_LOJA[loja] || "Oferta", quando: new Date().toISOString() }); guardar("hist", hist.slice(0, 30));
    avisar(D.config.servidor ? "✅ Enviado! O servidor publica em instantes." : "✅ Enviado! O robô publica em alguns minutos e te avisa no Telegram."); location.hash = "dashboard";
  }, ev.currentTarget);
  if (inicial) atualizar();
};

// ------------------------------------------------------------------ FILA
TELAS.fila = async (el) => {
  el.innerHTML = `<div class="linha entre"><div><h1>Fila de ofertas</h1><p class="sub">O que o robô achou e ainda vai sair. ⭐ fura a fila, ✏️ edita, 🗑 tira. Ofertas com mais de 24 h saem da fila.</p></div>
    <select id="f-nicho" style="width:auto"><option value="">Todos os nichos</option>${NICHOS.map(n => `<option>${n}</option>`).join("")}</select></div>
    <div class="cards" id="cards"></div>`;
  const desenhar = () => {
    const n = $("#f-nicho").value;
    const lista = D.fila.filter(p => !n || p.categoria === n).sort((a, b) => ((D.acoes[b.id]?.acao === "prioridade") - (D.acoes[a.id]?.acao === "prioridade")) || (b.pontuacao || 0) - (a.pontuacao || 0));
    $("#cards").innerHTML = lista.map(p => {
      const a = D.acoes[p.id] || {}, ex = a.acao === "excluir", pr = a.acao === "prioridade";
      const nome = a.nome || p.nome, por = precoNum(a.por) || p.preco, de = precoNum(a.de) || p.preco_original;
      return `<div class="oferta ${pr ? "prio" : ""}" style="${ex ? "opacity:.45" : ""}" data-id="${esc(p.id)}">
        <div class="img"><img loading="lazy" src="${esc(a.imagem || p.imagem_url || p.imagem)}" onerror="this.src='icone-192.png'">
          <span class="tag">${lojaTag(p.fonte)}</span>${p.desconto >= 5 ? `<span class="off">-${Math.round(p.desconto)}%</span>` : ""}</div>
        <div class="info"><span class="rot">${esc(p.categoria || "")}${pr ? " • ⭐ prioridade" : ""}${ex ? " • 🗑 excluída" : ""}</span>
          <div class="nome">${esc(nome)}</div>${de > por ? `<div class="de">${real(de)}</div>` : ""}<div class="por">${real(por)}</div>
          ${a.cupom ? `<span class="pilula cor">🎟️ ${esc(a.cupom)}</span>` : ""}</div>
        <div class="acoes"><button class="bt mini ${pr ? "" : "leve"}" data-a="prioridade">⭐</button><button class="bt mini leve" data-a="editar">✏️</button>
          <button class="bt mini ${ex ? "" : "perigo"}" data-a="excluir">${ex ? "↩️" : "🗑"}</button><a class="bt mini leve" href="${esc(p.link)}" target="_blank" rel="noopener">↗</a></div></div>`;
    }).join("") || '<div class="card vazio" style="grid-column:1/-1">A fila está vazia. Ela enche na próxima rodada do robô.</div>';
    $$("#cards [data-a]").forEach(b => b.onclick = () => acaoFila(b.closest(".oferta").dataset.id, b.dataset.a, desenhar));
  };
  $("#f-nicho").onchange = desenhar; desenhar();
};
async function acaoFila(id, acao, redesenhar) {
  const a = { ...(D.acoes[id] || {}) };
  if (acao === "editar") {
    const p = D.fila.find(x => x.id === id);
    const nome = prompt("Nome do produto:", a.nome || p.nome); if (nome === null) return;
    const por = prompt("Preço (Por):", a.por || precoTxt(p.preco)); if (por === null) return;
    const cupom = prompt("Cupom (deixe vazio se não tiver):", a.cupom || ""); if (cupom === null) return;
    Object.assign(a, { nome: nome.trim(), por: por.trim(), cupom: cupom.trim() });
  } else a.acao = a.acao === acao ? "" : acao;
  D.acoes[id] = a;
  const vivos = new Set(D.fila.map(x => x.id)); for (const k of Object.keys(D.acoes)) if (!vivos.has(k)) delete D.acoes[k];
  redesenhar();
  await tentar(() => gravarArq("central/fila_acoes.json", D.acoes, "Fila"));
  avisar(acao === "prioridade" ? (a.acao ? "⭐ Vai sair primeiro" : "Prioridade tirada") : acao === "excluir" ? (a.acao ? "🗑 Não vai sair" : "↩️ Voltou para a fila") : "✏️ Editada");
}

// ------------------------------------------------------------------ AGENDAMENTOS
const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
TELAS.agenda = async (el) => {
  el.innerHTML = `<h1>Agendamentos</h1><p class="sub">Ofertas e mensagens com dia e hora, uma vez ou toda semana. O robô confere de hora em hora.</p>
  <div class="grade g2 quebra"><div class="card"><h2>Novo agendamento</h2>
    <div class="chips" id="tipo"><span class="chip on" data-v="mensagem">💬 Mensagem</span><span class="chip" data-v="oferta">🛒 Oferta por link</span></div>
    <label>Título (só para você)</label><input id="titulo" placeholder="Ex.: Bom dia com cupom">
    <div id="campo-msg"><label>Mensagem</label><textarea id="msg" placeholder="Texto que vai para o canal e os grupos"></textarea>
      <label>Link de uma imagem (opcional)</label><input id="img" placeholder="https://..."></div>
    <div id="campo-of" class="esconde"><label>Link ou texto do Compartilhar</label><textarea id="of-texto"></textarea>
      <div class="campos"><div><label>Nome</label><input id="of-nome"></div><div><label>Por (R$)</label><input id="of-por" inputmode="decimal"></div><div><label>Cupom</label><input id="of-cupom"></div></div></div>
    <label>Repetição</label><div class="chips" id="rep"><span class="chip on" data-v="uma">Uma vez</span><span class="chip" data-v="semana">Toda semana</span></div>
    <div id="uma" class="campos"><div><label>Dia</label><input id="dia" type="date"></div><div><label>Hora</label><select id="hora"></select></div></div>
    <div id="semana" class="esconde"><label>Dias</label><div class="chips" id="dias">${DIAS.map((d, i) => `<span class="chip" data-v="${i}">${d}</span>`).join("")}</div>
      <label>Hora</label><select id="hora2"></select></div>
    <button class="bt cheio" id="bt-salvar">⏰ Agendar</button></div>
    <div class="card"><h2>Agendados</h2><div id="lista"></div></div></div>`;
  let tipo = "mensagem", rep = "uma";
  for (const s of ["#hora", "#hora2"]) for (let h = 7; h <= 23; h++) $(s).insertAdjacentHTML("beforeend", `<option value="${h}">${h}:00</option>`);
  $("#dia").value = hojeISO(); $("#hora").value = Math.min(23, new Date().getHours() + 1); $("#hora2").value = 9;
  $$("#tipo .chip").forEach(c => c.onclick = () => { tipo = c.dataset.v; $$("#tipo .chip").forEach(x => x.classList.toggle("on", x === c)); $("#campo-msg").classList.toggle("esconde", tipo !== "mensagem"); $("#campo-of").classList.toggle("esconde", tipo !== "oferta"); });
  $$("#rep .chip").forEach(c => c.onclick = () => { rep = c.dataset.v; $$("#rep .chip").forEach(x => x.classList.toggle("on", x === c)); $("#uma").classList.toggle("esconde", rep !== "uma"); $("#semana").classList.toggle("esconde", rep !== "semana"); });
  $$("#dias .chip").forEach(c => c.onclick = () => c.classList.toggle("on"));
  const desenhar = () => {
    $("#lista").innerHTML = D.agenda.map((a, i) => {
      const quando = a.repetir ? `Toda ${a.repetir.dias.map(d => DIAS[d]).join(", ")} às ${a.repetir.hora}` : dataBR(a.quando);
      return `<div class="item"><div class="corpo"><div class="t">${a.tipo === "oferta" ? "🛒" : "💬"} ${esc(a.titulo || a.texto || "")}</div><div class="d">${quando}</div></div>
        ${troca("ag" + i, a.ativo !== false)}<button class="bt mini perigo" data-del="${i}">🗑</button></div>`;
    }).join("") || '<div class="vazio">Nenhum agendamento.</div>';
    D.agenda.forEach((a, i) => $("#ag" + i).onchange = (e) => { a.ativo = e.target.checked; salvar("Agendamento"); });
    $$("[data-del]").forEach(b => b.onclick = () => { if (confirm("Apagar este agendamento?")) { D.agenda.splice(+b.dataset.del, 1); salvar("Agendamento apagado"); desenhar(); } });
  };
  const salvar = (m) => tentar(async () => { await gravarArq("central/agenda.json", D.agenda, m); avisar("✅ Agenda salva"); });
  $("#bt-salvar").onclick = (ev) => tentar(async () => {
    const a = { id: "ag" + Date.now().toString(36), tipo, titulo: $("#titulo").value.trim(), ativo: true };
    if (tipo === "mensagem") { a.texto = $("#msg").value.trim(); a.imagem = $("#img").value.trim(); if (!a.texto) throw new Error("Escreva a mensagem."); }
    else { const d = lerTexto($("#of-texto").value); if (!d.link) throw new Error("Cole o link da oferta."); a.pedido = { link: d.link, texto: $("#of-texto").value, nome: $("#of-nome").value || d.nome, por: $("#of-por").value || precoTxt(d.por), de: d.de ? precoTxt(d.de) : "", cupom: $("#of-cupom").value || cupomDaLoja(lojaDe(d.link)) }; a.titulo = a.titulo || a.pedido.nome || d.link; }
    if (rep === "uma") a.quando = $("#dia").value + "T" + String($("#hora").value).padStart(2, "0") + ":00";
    else { const dias = $$("#dias .chip.on").map(c => +c.dataset.v); if (!dias.length) throw new Error("Escolha os dias."); a.repetir = { dias, hora: String($("#hora2").value).padStart(2, "0") + ":00" }; }
    D.agenda = (await lerArq("central/agenda.json", [])) || []; D.agenda.push(a);
    await gravarArq("central/agenda.json", D.agenda, "Agendamento"); avisar("⏰ Agendado!"); desenhar();
  }, ev.currentTarget);
  desenhar();
};

// ------------------------------------------------------------------ ENVIOS
TELAS.envios = async (el) => {
  const hist = guardado("hist", []);
  el.innerHTML = `<h1>Envios</h1><p class="sub">Tudo o que o robô publicou (últimos 120).</p>
    <div class="card"><input id="q" placeholder="🔎 Buscar por nome ou nº"><div id="lista" style="margin-top:8px"></div></div>
    ${hist.length ? `<div class="esp"></div><div class="card"><h2>Enviados por este aparelho</h2>${hist.slice(0, 10).map(h => `<div class="item"><div class="corpo"><div class="t">${esc(h.nome)}</div><div class="d">${esc(h.loja)} • ${dataBR(h.quando)}</div></div></div>`).join("")}</div>` : ""}`;
  const desenhar = () => {
    const q = $("#q").value.toLowerCase().replace("#", "").trim();
    $("#lista").innerHTML = (D.estado.envios || []).filter(p => !q || String(p.numero) === q || (p.nome || "").toLowerCase().includes(q)).map(itemEnvio).join("") || '<div class="vazio">Nada encontrado.</div>';
  };
  $("#q").oninput = desenhar; desenhar();
};

// ------------------------------------------------------------------ GRUPOS E CANAIS
TELAS.grupos = async (el) => {
  const c = D.config, disp = D.estado.grupos_disponiveis || [];
  const ativos = new Set((c.grupos_whatsapp.length ? c.grupos_whatsapp.filter(g => g.ativo !== false) : [{ id: "120363433943184102@g.us" }]).map(g => g.id));
  el.innerHTML = `<h1>Grupos e canais</h1><p class="sub">Para onde as ofertas vão.</p>
  <div class="grade g2 quebra"><div class="card"><h2>Canais</h2>
    ${[["telegram", "📢 Canal do Telegram"], ["whatsapp", "📲 Grupos do WhatsApp"], ["instagram", "📸 Instagram (feed e story)"], ["catalogo", "🛍️ Catálogo do WhatsApp Business"]].map(([k, t]) =>
      `<div class="item"><div class="corpo"><div class="t">${t}</div></div>${troca("c-" + k, c.canais[k] !== false)}</div>`).join("")}</div>
  <div class="card"><h2>Grupos de envio do WhatsApp</h2>
    ${disp.length ? disp.map((g, i) => `<div class="item"><div class="corpo"><div class="t">${esc(g.nome || g.id)}</div><div class="d">${g.membros} membros${g.admin ? " • você é admin" : ""}</div></div>${troca("g" + i, ativos.has(g.id))}</div>`).join("")
      : '<div class="vazio">A lista de grupos aparece depois da próxima rodada do robô.</div>'}
    <p class="rot">Para um grupo novo aparecer aqui, adicione o número do robô nele (como admin) e espere a próxima rodada. Envie para poucos grupos por vez: o WhatsApp bloqueia números que mandam demais.</p></div></div>`;
  for (const k of ["telegram", "whatsapp", "instagram", "catalogo"]) $("#c-" + k).onchange = (e) => tentar(() => salvarConfig({ canais: { ...c.canais, [k]: e.target.checked } }, "Canais"));
  disp.forEach((g, i) => $("#g" + i).onchange = () => tentar(() => salvarConfig({ grupos_whatsapp: disp.map((x, j) => ({ id: x.id, nome: x.nome, ativo: $("#g" + j).checked })) }, "Grupos de envio")));
};

// ------------------------------------------------------------------ MONITOR DE MEMBROS
TELAS.membros = async (el) => {
  const m = D.estado.membros || {};
  const nomes = Object.fromEntries((D.estado.grupos_disponiveis || []).map(g => [g.id, g.nome]));
  const blocos = Object.entries(m).map(([id, s]) => {
    const dias = s.dias.slice(-14), u = dias[dias.length - 1] || {};
    const sem = dias.slice(-7).reduce((a, d) => a + (d.entraram || 0) - (d.sairam || 0), 0);
    const max = Math.max(1, ...dias.map(d => Math.max(d.entraram || 0, d.sairam || 0)));
    return `<div class="card"><div class="linha entre"><h2 style="margin:0">${id === "telegram" ? "📢" : "📲"} ${esc(nomes[id] || s.nome || id)}</h2><span class="num" style="font-size:22px">${u.total ?? "—"}</span></div>
      <div class="linha" style="margin:6px 0 4px"><span class="pilula ok">+${u.entraram || 0} entraram hoje</span><span class="pilula erro">−${u.sairam || 0} saíram hoje</span><span class="pilula">${sem >= 0 ? "+" : ""}${sem} na semana</span></div>
      <div class="barras" style="height:110px">${dias.map(d => `<div><b class="${(d.entraram || 0) - (d.sairam || 0) >= 0 ? "mais" : "menos"}">${(d.entraram || 0) - (d.sairam || 0) || ""}</b><i style="height:${Math.round((d.entraram || 0) / max * 100)}%;background:var(--verde)"></i><small>${d.data.slice(8)}</small></div>`).join("")}</div></div>`;
  });
  el.innerHTML = `<h1>Monitor de membros</h1><p class="sub">Quem entrou e quem saiu dos seus grupos e do canal, por dia. Atualiza a cada rodada do robô.</p>
    <div class="grade g2 quebra">${blocos.join("") || '<div class="card vazio">Os números aparecem depois da próxima rodada do robô.</div>'}</div>`;
};

// ------------------------------------------------------------------ SITE DO GRUPO
TELAS.site = async (el) => {
  const sg = D.config.site_grupo, disp = D.estado.grupos_disponiveis || [], mem = D.estado.membros || {};
  const total = (id) => { const d = mem[id]?.dias; return d && d.length ? d[d.length - 1].total : null; };
  const links = sg.links.length ? sg.links : [{ nome: "Grupo 1", link: "https://chat.whatsapp.com/GJgfNwXiPQp6M3xpeo4zZR", id: "120363433943184102@g.us", limite: 1000 }];
  const daVez = links.find(l => (total(l.id) ?? 0) < (+l.limite || 1000)) || links[links.length - 1];
  el.innerHTML = `<h1>Site do grupo</h1><p class="sub">Página para anúncios e link da bio. Quando um grupo enche, o botão passa sozinho para o próximo.</p>
  <div class="card"><div class="linha entre"><div><div class="rot">Endereço da página</div><b>${SITE}/grupo/</b></div>
    <div class="linha"><button class="bt leve" id="bt-copiar">📋 Copiar</button><a class="bt leve" href="${SITE}/grupo/" target="_blank">Abrir ↗</a></div></div>
    <p class="rot" style="margin-bottom:0">Agora o botão leva para: <b>${esc(daVez?.nome || "—")}</b></p></div><div class="esp"></div>
  <div class="card"><h2>Grupos na rotação (em ordem)</h2><div id="links"></div><button class="bt leve" id="bt-add">➕ Adicionar grupo</button></div><div class="esp"></div>
  <div class="card"><h2>Pixel da Meta</h2><p class="rot">Mede visitas e cliques no botão dos seus anúncios (eventos PageView e Lead).</p>
    <label>ID do Pixel (só números)</label><input id="pixel" inputmode="numeric" value="${esc(sg.pixel || "")}" placeholder="Ex.: 1234567890"></div>
  <button class="bt cheio" id="bt-salvar">Salvar site do grupo</button>`;
  const desenhar = () => {
    $("#links").innerHTML = links.map((l, i) => `<div class="card" style="background:var(--card2);margin-bottom:10px"><div class="campos">
      <div><label>Nome</label><input data-i="${i}" data-k="nome" value="${esc(l.nome || "")}"></div>
      <div><label>Link de convite</label><input data-i="${i}" data-k="link" value="${esc(l.link || "")}" placeholder="https://chat.whatsapp.com/..."></div>
      <div><label>Grupo (para contar membros)</label><select data-i="${i}" data-k="id"><option value="">—</option>${disp.map(g => `<option value="${esc(g.id)}" ${g.id === l.id ? "selected" : ""}>${esc(g.nome)}</option>`).join("")}</select></div>
      <div><label>Encher até (membros)</label><input data-i="${i}" data-k="limite" inputmode="numeric" value="${l.limite || 1000}"></div></div>
      <div class="linha entre" style="margin-top:8px"><span class="rot">${total(l.id) !== null ? total(l.id) + " membros agora" : ""}</span><button class="bt mini perigo" data-del="${i}">Remover</button></div></div>`).join("");
    $$("#links [data-k]").forEach(x => x.oninput = x.onchange = () => { links[+x.dataset.i][x.dataset.k] = x.dataset.k === "limite" ? +x.value || 1000 : x.value; });
    $$("#links [data-del]").forEach(b => b.onclick = () => { links.splice(+b.dataset.del, 1); desenhar(); });
  };
  $("#bt-add").onclick = () => { links.push({ nome: "Grupo " + (links.length + 1), link: "", id: "", limite: 1000 }); desenhar(); };
  $("#bt-copiar").onclick = () => navigator.clipboard.writeText(SITE + "/grupo/").then(() => avisar("📋 Copiado"));
  $("#bt-salvar").onclick = (ev) => tentar(() => salvarConfig({ site_grupo: { links: links.filter(l => (l.link || "").startsWith("http")), pixel: $("#pixel").value.replace(/\D/g, "") } }, "Site do grupo"), ev.currentTarget);
  desenhar();
};

// ------------------------------------------------------------------ RITMO
TELAS.ritmo = async (el) => {
  const c = D.config;
  el.innerHTML = `<h1>Ritmo de envio</h1><p class="sub">Quando e quanto o robô posta sozinho.</p>
  <div class="card"><div class="item"><div class="corpo"><div class="t">Envio automático de ofertas</div><div class="d">Desligado: só sai o que você mandar ou agendar.</div></div>${troca("ativo", c.ativo)}</div></div><div class="esp"></div>
  <div class="card"><h2>Horários das rodadas</h2><div class="chips" id="horas">${Array.from({ length: 17 }, (_, i) => i + 7).map(h => `<span class="chip ${c.horarios.map(Number).includes(h) ? "on" : ""}" data-v="${h}">${h}h</span>`).join("")}</div>
    <div class="campos"><div><label>Ofertas por rodada</label><input id="qtd" type="number" min="1" max="15" value="${c.ofertas_por_rodada}"></div>
      <div><label>No WhatsApp, por rodada</label><input id="wa" type="number" min="0" max="10" value="${c.whatsapp_por_rodada}"></div>
      <div><label>Hora da oferta-bomba</label><input id="bomba" type="number" min="7" max="23" value="${c.hora_bomba}"></div></div></div><div class="esp"></div>
  <div class="card"><h2>Intervalo entre ofertas (aleatório, para não parecer robô)</h2>
    <div class="campos"><div><label>Mínimo (segundos)</label><input id="imin" type="number" min="5" value="${c.intervalo_min}"></div><div><label>Máximo (segundos)</label><input id="imax" type="number" min="5" value="${c.intervalo_max}"></div></div></div>
  <div class="esp"></div><div class="card"><h2>🧠 Inteligência</h2>
    ${[["datas_especiais", "🎁 Datas especiais", "Natal, Ano Novo, Volta às aulas, Dia das Mães… Ofertas que combinam com a data sobem na fila e ganham selo e chamada no clima."],
       ["horarios_auto", "⏰ Horários inteligentes", "Mais ofertas nas horas que mais vendem e menos nas fracas (começa a valer com 20 vendas marcadas)."],
       ["ia_curadoria", "🧐 IA curadora", "A IA tira produto duvidoso ou genérico e limpa os títulos bagunçados (precisa da IA ligada em Templates)."],
       ["assistente", "🛍️ Assistente no privado", "Quem pergunta no privado do robô (\"tem fone até 100?\") recebe até 3 ofertas com o seu link. Até 6 perguntas por pessoa por dia."]]
      .map(([k, t, d]) => `<div class="item"><div class="corpo"><div class="t">${t}</div><div class="d">${d}</div></div>${troca("int-" + k, c[k])}</div>`).join("")}
  </div>
  <div class="esp"></div><div class="card"><h2>Divisão por loja (% de cada rodada)</h2>
    <p class="rot">Ex.: Shopee 50, Mercado Livre 25, Amazon 25. Deixe tudo em branco para não limitar. Se faltar oferta de uma loja, as outras completam a rodada.</p>
    <div class="campos">${LOJAS.map(l => `<div><label>${l}</label><input data-mix="${l}" type="number" min="0" max="100" placeholder="—" value="${(c.mix_lojas || {})[l] ?? ""}"></div>`).join("")}</div></div><div class="esp"></div>
  <button class="bt cheio" id="bt-salvar">Salvar ritmo</button>`;
  $$("#horas .chip").forEach(x => x.onclick = () => x.classList.toggle("on"));
  ["datas_especiais", "horarios_auto", "ia_curadoria", "assistente"].forEach(k => $("#int-" + k).onchange = (e) => tentar(() => salvarConfig({ [k]: e.target.checked }, "Inteligência")));
  $("#bt-salvar").onclick = (ev) => tentar(() => salvarConfig({
    ativo: $("#ativo").checked, horarios: $$("#horas .chip.on").map(x => +x.dataset.v), ofertas_por_rodada: +$("#qtd").value || 8,
    whatsapp_por_rodada: +$("#wa").value, hora_bomba: +$("#bomba").value || 21, intervalo_min: +$("#imin").value || 30, intervalo_max: +$("#imax").value || 90,
    mix_lojas: Object.fromEntries($$("[data-mix]").filter(i => i.value.trim() !== "").map(i => [i.dataset.mix, Math.max(0, Math.min(100, +i.value))])),
  }, "Ritmo"), ev.currentTarget);
};

// ------------------------------------------------------------------ FILTROS E NICHOS
const listaTxt = (a) => (a || []).join(", ");
const txtLista = (t) => t.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
TELAS.filtros = async (el) => {
  const c = D.config;
  el.innerHTML = `<h1>Filtros e nichos</h1><p class="sub">O que pode e o que não pode entrar nas ofertas automáticas. As que você manda passam sempre.</p>
  <div class="card"><h2>Nichos</h2><div class="chips" id="nichos">${NICHOS.map(n => `<span class="chip ${c.nichos_desligados.includes(n) ? "" : "on"}" data-v="${n}">${n}</span>`).join("")}</div></div><div class="esp"></div>
  <div class="card"><h2>Qualidade da oferta</h2><div class="campos">
    <div><label>Desconto mínimo (%)</label><input id="desc" type="number" value="${c.desconto_minimo}"></div>
    <div><label>Vendas/curtidas mínimas</label><input id="vend" type="number" value="${c.vendas_minimas}"></div>
    <div><label>Preço mínimo (R$)</label><input id="pmin" type="number" value="${c.preco_minimo}"></div>
    <div><label>Preço máximo (R$)</label><input id="pmax" type="number" value="${c.preco_maximo}"></div>
    <div><label>Máx. do mesmo nicho por rodada</label><input id="mxn" type="number" min="1" value="${c.max_por_nicho}"></div></div></div><div class="esp"></div>
  <div class="grade g2 quebra"><div class="card"><h2>🚫 Palavras proibidas</h2><p class="rot">Oferta com qualquer uma delas nunca entra. Separe por vírgula.</p><textarea id="proib" placeholder="capinha, película, adesivo">${esc(listaTxt(c.palavras_proibidas))}</textarea></div>
    <div class="card"><h2>✅ Palavras permitidas</h2><p class="rot">Se preencher, só entra oferta com pelo menos uma delas. Vazio = tudo dos nichos.</p><textarea id="perm" placeholder="air fryer, aspirador, furadeira">${esc(listaTxt(c.palavras_permitidas))}</textarea></div></div>
  <button class="bt cheio" id="bt-salvar">Salvar filtros</button>`;
  $$("#nichos .chip").forEach(x => x.onclick = () => x.classList.toggle("on"));
  $("#bt-salvar").onclick = (ev) => tentar(() => salvarConfig({
    nichos_desligados: $$("#nichos .chip:not(.on)").map(x => x.dataset.v), desconto_minimo: +$("#desc").value, vendas_minimas: +$("#vend").value,
    preco_minimo: +$("#pmin").value, preco_maximo: +$("#pmax").value, max_por_nicho: +$("#mxn").value || 2,
    palavras_proibidas: txtLista($("#proib").value), palavras_permitidas: txtLista($("#perm").value),
  }, "Filtros"), ev.currentTarget);
};

// ------------------------------------------------------------------ TEMPLATES
const CHAMADAS = ["🔥 OFERTA RELÂMPAGO", "💥 PREÇO DESPENCOU", "⚡ CORRE QUE ACABA", "🚨 ACHADINHO DO DIA", "🤑 DESCONTO ABSURDO"];
function templateDe(loja) { const t = D.config.templates || {}; return t[loja] || t.padrao || TEMPLATE_PADRAO; }
function renderizar(modelo, p) {
  const v = { chamada: (p.chamada || CHAMADAS[0]) + (p.numero ? "  •  Nº " + p.numero : ""), frase: p.frase || "", nome: p.nome, de: p.preco_original > p.preco ? real(p.preco_original) : "", por: real(p.preco),
    desconto: p.desconto >= 1 ? String(Math.round(p.desconto)) : "", cupom: p.cupom || "", link: p.link, loja: p.fonte || "", numero: String(p.numero || ""), selo: p.menor_preco ? "📉 Menor preço dos últimos 30 dias" : "" };
  const vazio = (t) => [...t.matchAll(/\{(\w+)\}/g)].some(m => m[1] in v && !v[m[1]]);
  let t = modelo.replace(/\[\[([\s\S]*?)\]\]/g, (_, x) => vazio(x) ? "" : x);
  t = t.split("\n").filter(l => !vazio(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m);
}
function formatarWA(t) {
  return esc(t).replace(/(^|[^\w*])\*([^*\n]+)\*(?![\w*])/g, "$1<b>$2</b>").replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/g, "$1<i>$2</i>")
    .replace(/(^|[^\w~])~([^~\n]+)~(?![\w~])/g, "$1<s>$2</s>").replace(/(https?:\/\/[^\s<]+)/g, '<a style="color:#53bdeb">$1</a>');
}
TELAS.templates = async (el) => {
  const abas = ["padrao", ...LOJAS]; let aba = "padrao";
  const t = { ...(D.config.templates || {}) };
  const exemplo = { chamada: D.config.ia ? "🍟 FRITURA SEM ÓLEO, PREÇO SEM SUSTO" : "", frase: D.config.ia ? "Pra quem quer batata crocante sem sujar a cozinha toda." : "", nome: "Air Fryer Mondial 4L Family Preta", preco: 199.9, preco_original: 399.9, desconto: 50, cupom: "ACHEI10", link: "https://s.shopee.com.br/abc123", fonte: "Shopee", numero: 128, menor_preco: true };
  el.innerHTML = `<h1>Templates</h1><p class="sub">O texto de cada oferta, por loja. Sem template próprio, a loja usa o Padrão.</p>
  <div class="card" style="margin-bottom:14px"><div class="item"><div class="corpo"><div class="t">🤖 IA nas mensagens</div>
    <div class="d">A IA escreve uma chamada diferente e uma frase de destaque ({frase}) para cada oferta. Sem a chave da IA no servidor, sai o texto de sempre.</div></div>${troca("ia", D.config.ia)}</div>
    <div class="chips" id="ia-modelo" style="margin-top:8px"><span class="chip ${D.config.ia_modelo !== "haiku" ? "on" : ""}" data-v="opus">Opus 5.5 — texto melhor (≈ US$ 0,01 por oferta)</span><span class="chip ${D.config.ia_modelo === "haiku" ? "on" : ""}" data-v="haiku">Haiku 5.5 — bem mais barato (≈ US$ 0,0005 por oferta)</span></div></div>
  <div class="tabs" id="abas">${abas.map(a => `<span class="chip ${a === aba ? "on" : ""}" data-v="${a}">${a === "padrao" ? "Padrão (todas)" : a}</span>`).join("")}</div>
  <div class="grade g2 quebra"><div class="card"><h2>Conteúdo do template</h2>
    <div class="vars">${["chamada", "frase", "selo", "nome", "de", "por", "desconto", "cupom", "link", "loja", "numero"].map(x => `<button data-v="{${x}}">{${x}}</button>`).join("")}<button data-v="[[ ]]">[[ opcional ]]</button></div>
    <textarea id="tpl" style="min-height:300px;font:13.5px/1.5 ui-monospace,Menlo,monospace"></textarea>
    <p class="rot"><code>*negrito*</code> <code>_itálico_</code> <code>~riscado~</code>. Linha com variável vazia some sozinha (ex.: sem cupom, some a linha do cupom). O que estiver entre <code>[[ ]]</code> some se a variável de dentro estiver vazia.</p>
    <div class="linha"><button class="bt" id="bt-salvar">Salvar template</button><button class="bt leve" id="bt-padrao">Restaurar padrão</button><button class="bt leve" id="bt-auto">Usar texto automático</button></div></div>
  <div class="card"><h2>Prévia</h2><div class="conversa"><div class="balao" id="prev"></div></div>
    <div class="chips" style="margin-top:10px" id="ex"><span class="chip on" data-v="tudo">Com desconto e cupom</span><span class="chip" data-v="sem">Sem desconto e sem cupom</span></div></div></div>`;
  let modo = "tudo";
  const carregarAba = () => { $("#tpl").value = t[aba] || (aba === "padrao" ? TEMPLATE_PADRAO : t.padrao || TEMPLATE_PADRAO); previa(); };
  const previa = () => { const p = modo === "tudo" ? exemplo : { ...exemplo, preco_original: exemplo.preco, desconto: 0, cupom: "" };
    $("#prev").innerHTML = formatarWA(renderizar($("#tpl").value, { ...p, fonte: aba === "padrao" ? "Shopee" : aba })) + `<span class="hora">12:14 ✓✓</span>`; };
  $$("#abas .chip").forEach(c => c.onclick = () => { aba = c.dataset.v; $$("#abas .chip").forEach(x => x.classList.toggle("on", x === c)); carregarAba(); });
  $$("#ex .chip").forEach(c => c.onclick = () => { modo = c.dataset.v; $$("#ex .chip").forEach(x => x.classList.toggle("on", x === c)); previa(); });
  $$(".vars button").forEach(b => b.onclick = () => { const ta = $("#tpl"), i = ta.selectionStart; ta.value = ta.value.slice(0, i) + b.dataset.v + ta.value.slice(ta.selectionEnd); ta.focus(); ta.selectionStart = ta.selectionEnd = i + b.dataset.v.length; previa(); });
  $("#tpl").oninput = previa;
  $("#ia").onchange = (e) => tentar(async () => { await salvarConfig({ ia: e.target.checked }, e.target.checked ? "IA ligada" : "IA desligada"); abrir(); });
  $$("#ia-modelo .chip").forEach(c => c.onclick = () => tentar(async () => { $$("#ia-modelo .chip").forEach(x => x.classList.toggle("on", x === c)); await salvarConfig({ ia_modelo: c.dataset.v }, "Modelo da IA"); }));
  $("#bt-salvar").onclick = (ev) => tentar(() => { t[aba] = $("#tpl").value; return salvarConfig({ templates: t }, "Template " + aba); }, ev.currentTarget);
  $("#bt-padrao").onclick = () => { $("#tpl").value = TEMPLATE_PADRAO; previa(); };
  $("#bt-auto").onclick = (ev) => tentar(async () => { delete t[aba]; D.config.templates = t; await gravarArq("central/config.json", D.config, "Template automático"); avisar("✅ Esta loja volta ao texto automático do robô"); carregarAba(); }, ev.currentTarget);
  carregarAba();
};

// ------------------------------------------------------------------ CUPONS
TELAS.cupons = async (el) => {
  const c = { ...guardado("cupons", {}), ...Object.fromEntries(Object.entries(CHAVE_LOJA).map(([k, v]) => [k, (D.config.cupons || {})[v]]).filter(x => x[1])) };
  el.innerHTML = `<h1>Meus cupons</h1><p class="sub">O cupom de cada loja entra sozinho quando você envia uma oferta daquela loja.</p>
  <div class="card"><div class="campos">${Object.entries(CHAVE_LOJA).map(([k, v]) => `<div><label>${v}</label><input data-k="${k}" value="${esc(c[k] || "")}" autocapitalize="characters"></div>`).join("")}</div>
  <button class="bt cheio" id="bt-salvar">Salvar cupons</button></div><div class="esp"></div>
  <div class="card"><h2>Cupons automáticos (com regras)</h2><p class="rot">Entram sozinhos nas ofertas automáticas que se encaixam. Vale o primeiro da lista que servir.</p>
    <div id="regras"></div>
    <div class="campos"><div><label>Código ou frase</label><input id="r-cod" autocapitalize="characters" placeholder="ACHEI10"></div>
      <div><label>Loja</label><select id="r-loja"><option value="">Todas</option>${LOJAS.map(l => `<option>${l}</option>`).join("")}</select></div>
      <div><label>Compra mínima (R$)</label><input id="r-min" type="number" min="0" placeholder="0"></div>
      <div><label>Válido até</label><input id="r-val" type="date"></div>
      <div><label>Só produtos com (opcional)</label><input id="r-pal" placeholder="air fryer, fone"></div>
      <div><label><input id="r-of" type="checkbox"> Só loja oficial</label></div></div>
    <button class="bt leve" id="bt-regra">＋ Adicionar cupom</button></div>`;
  $("#bt-salvar").onclick = (ev) => tentar(async () => {
    const loc = {}, cfg = {};
    $$("[data-k]").forEach(i => { const v = i.value.trim(); if (v) { loc[i.dataset.k] = v; cfg[CHAVE_LOJA[i.dataset.k]] = v; } });
    guardar("cupons", loc); await salvarConfig({ cupons: cfg }, "Cupons");
  }, ev.currentTarget);
  let regras = [...(D.config.cupons_regras || [])];
  const desenhar = () => {
    const hoje = hojeISO();
    $("#regras").innerHTML = regras.map((r, i) => `<div class="item" style="${r.validade && r.validade < hoje ? "opacity:.45" : ""}"><div class="corpo"><div class="t">🎟️ ${esc(r.codigo)}</div>
      <div class="d">${esc(r.loja || "Todas as lojas")}${+r.minimo ? " • a partir de " + real(+r.minimo) : ""}${r.validade ? " • até " + r.validade.split("-").reverse().join("/") + (r.validade < hoje ? " (vencido)" : "") : ""}${r.palavras ? " • " + esc(r.palavras) : ""}${r.oficial ? " • loja oficial" : ""}</div></div>
      <button class="bt leve" data-del="${i}">Remover</button></div>`).join("") || '<div class="vazio">Nenhum cupom automático.</div>';
    $$("[data-del]").forEach(b => b.onclick = (ev) => tentar(async () => { regras.splice(+b.dataset.del, 1); await salvarConfig({ cupons_regras: regras }, "Cupons"); desenhar(); }, ev.currentTarget));
  };
  desenhar();
  $("#bt-regra").onclick = (ev) => tentar(async () => {
    const codigo = $("#r-cod").value.trim(); if (!codigo) throw new Error("Escreva o código do cupom.");
    regras.push({ codigo: / /.test(codigo) ? codigo : codigo.toUpperCase(), loja: $("#r-loja").value, minimo: +$("#r-min").value || 0, validade: $("#r-val").value, palavras: $("#r-pal").value.trim(), oficial: $("#r-of").checked });
    await salvarConfig({ cupons_regras: regras }, "Cupons");
    ["#r-cod", "#r-min", "#r-val", "#r-pal"].forEach(x => $(x).value = ""); $("#r-of").checked = false; desenhar();
  }, ev.currentTarget);
};

// ------------------------------------------------------------------ COMISSÕES
// Importa os relatórios de afiliado (CSV ou Excel) de cada loja e soma as comissões.
// Fica salvo em central/comissoes.json (só pedidos, sem dados de clientes).
function lerCSV(txt) {
  txt = txt.replace(/^﻿/, "");
  const l1 = txt.split("\n").find(l => l.trim()) || "";
  const sep = [";", ",", "\t"].sort((a, b) => l1.split(b).length - l1.split(a).length)[0];
  const linhas = []; let campo = "", linha = [], aspas = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (aspas) { if (c === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += c; }
    else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && txt[i + 1] === "\n") i++; linha.push(campo); linhas.push(linha); linha = []; campo = ""; }
    else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter(l => l.some(x => x.trim()));
}
async function lerPlanilha(arq) {
  if (/\.(xlsx|xls)$/i.test(arq.name)) {
    if (!window.XLSX) await new Promise((ok, erro) => { const s = document.createElement("script"); s.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"; s.onload = ok; s.onerror = () => erro(new Error("Não consegui abrir Excel. Salve o relatório como CSV.")); document.head.appendChild(s); });
    const wb = XLSX.read(await arq.arrayBuffer());
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" }).filter(l => l.some(x => String(x).trim()));
  }
  return lerCSV(await arq.text());
}
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const valorNum = (v) => {
  let t = String(v ?? "").replace(/[^\d,.\-]/g, "");
  if (!t) return 0;
  if (t.includes(",") && (!t.includes(".") || t.lastIndexOf(",") > t.lastIndexOf("."))) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  return parseFloat(t) || 0;
};
function dataISO(v) {
  const s = String(v || "").trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) { const a = m[3].length === 2 ? "20" + m[3] : m[3]; return `${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  const d = new Date(s); return isNaN(d) ? "" : d.toISOString().slice(0, 10);
}
function lojaDoRelatorio(nome, cab) {
  const t = semAcento(nome + " " + cab.join(" "));
  if (/shopee|sub_id|id do item/.test(t)) return "Shopee";
  if (/amazon|asin|tracking id|taxas de publicidade|ad fees/.test(t)) return "Amazon";
  if (/aliexpress|ali express/.test(t)) return "AliExpress";
  if (/mercado ?livre|meli|mlb/.test(t)) return "Mercado Livre";
  return "";
}
function interpretar(linhas, nomeArq) {
  // acha a linha de cabeçalho (a primeira com cara de títulos)
  const iCab = Math.max(0, linhas.slice(0, 15).findIndex(l => l.filter(x => /[a-zA-Z]/.test(x)).length >= 3 && l.some(x => /comiss|commission|ad fee|taxa|ganho|earning/i.test(x))));
  const cab = linhas[iCab].map(semAcento);
  const col = (re, evitar) => { const i = cab.findIndex(c => re.test(c) && !(evitar && evitar.test(c))); return i; };
  const c = {
    comissao: [col(/comissao liquida|liquida do afiliado|net commission/), col(/comissao total|total commission/), col(/taxas de publicidade|ad fees|ganho|earning/), col(/comiss|commission/, /taxa de comiss|rate|%/)].find(i => i >= 0) ?? -1,
    data: [col(/horario do pedido|data do pedido|order (date|time)|data da compra/), col(/data|date|horario/)].find(i => i >= 0) ?? -1,
    produto: [col(/nome do item|nome do produto|item name|product name/), col(/produto|item|nome|name|titulo|title/, /loja|shop|seller|vendedor|categoria|category|id/)].find(i => i >= 0) ?? -1,
    pedido: col(/id do pedido|order id|numero do pedido|pedido/, /status|data|valor|horario/),
    status: col(/status|situacao/),
    venda: [col(/valor (do pedido|da compra|total)|preco|price|revenue|receita|gmv/, /comiss/)].find(i => i >= 0) ?? -1,
    sub: [col(/sub_?id ?1|sub_id1|subid1/), col(/sub_?id|subid|sub id/)].find(i => i >= 0) ?? -1,
  };
  if (c.comissao < 0) throw new Error("Não achei a coluna de comissão nesse arquivo.");
  const loja = lojaDoRelatorio(nomeArq, linhas[iCab]);
  const itens = linhas.slice(iCab + 1).map((l, n) => {
    const st = semAcento(l[c.status] || "");
    const status = /cancel|invalid|recus|devol|return|reembols|nao pago|unpaid/.test(st) ? "cancelada" : /conclu|complet|pago|paid|aprova|confirm|shipped|enviad|entreg|valid/.test(st) || !st ? "confirmada" : "pendente";
    return { loja, pedido: String(l[c.pedido] || "").trim(), data: dataISO(l[c.data]), produto: String(l[c.produto] || "").trim().slice(0, 140),
      venda: valorNum(l[c.venda]), comissao: valorNum(l[c.comissao]), status, n, sub: c.sub >= 0 ? String(l[c.sub] || "").trim().slice(0, 40) : "" };
  }).filter(x => x.comissao !== 0 || x.produto);
  return { loja, itens };
}
TELAS.comissoes = async (el) => {
  let dados = (await lerArq("central/comissoes.json", null)) || { itens: [], importados: [] };
  const des = (await lerArq("central/desempenho.json", null)) || {};
  const desempenhoHTML = () => {
    const lista = (o, ordem) => Object.entries(o || {}).sort(ordem || ((a, b) => b[1].comissao - a[1].comissao));
    const linha = ([k, v]) => `<div class="item"><div class="corpo"><div class="t">${esc(k)}</div><div class="d">${v.vendas} venda(s)${v.ofertas ? " • " + v.ofertas + " oferta(s)" : ""}</div></div><b>${real(v.comissao)}</b></div>`;
    const marc = `<p class="rot">${des.marcadas ? `${des.marcadas} de ${des.vendas} venda(s) com a marcação do robô.` : "Os links da Shopee agora saem marcados por canal e oferta. Importe o <b>Relatório de conversões</b> da Shopee (com a coluna Sub_id) e aqui aparece o que mais vende."} O robô usa isso para dar mais peso às categorias que vendem.</p>`;
    const pedidos = (des.desejos?.top || []).map(([t, n]) => `<span class="chip">${esc(t)} <b>${n}</b></span>`).join("");
    return `<div class="card"><h2>📈 O que mais vende</h2>${marc}
      ${des.marcadas ? `<div class="grade g3 quebra"><div><h3>Por canal</h3>${lista(des.canal).map(linha).join("")}</div>
        <div><h3>Por categoria</h3>${lista(des.categoria).slice(0, 8).map(linha).join("") || '<div class="vazio">—</div>'}</div>
        <div><h3>Melhores horários</h3>${lista(des.hora).slice(0, 6).map(linha).join("") || '<div class="vazio">—</div>'}</div></div>` : ""}
      ${(() => { const v = des.variante || {}, a = v.a || {}, b = v.b || {}; const po = (x) => (x.comissao || 0) / Math.max(x.ofertas || 0, 1);
        return (a.ofertas || b.ofertas) ? `<h3 style="margin-top:14px">🧪 Teste A/B das chamadas da IA</h3><div class="grade g2">
        <div class="item"><div class="corpo"><div class="t">A — divertida</div><div class="d">${a.ofertas || 0} oferta(s) • ${a.vendas || 0} venda(s)</div></div><b>${real(po(a))}/oferta</b></div>
        <div class="item"><div class="corpo"><div class="t">B — direta</div><div class="d">${b.ofertas || 0} oferta(s) • ${b.vendas || 0} venda(s)</div></div><b>${real(po(b))}/oferta</b></div></div>
        <p class="rot">Com 8+ vendas em cada, o estilo que vender 30% mais passa a ser usado em 80% das ofertas.</p>` : ""; })()}
      <h3 style="margin-top:14px">🔔 Lista de desejos</h3><p class="rot">${des.desejos?.pessoas ? des.desejos.pessoas + " pessoa(s) pediram aviso no privado do robô." : "Ainda ninguém. Divulgue no grupo: mande <b>quero</b> + o produto no privado do robô."}</p>
      ${pedidos ? `<div class="chips">${pedidos}</div>` : ""}</div><div class="esp"></div>`;
  };
  const desenhar = () => {
    const itens = dados.itens.filter(x => x.status !== "cancelada");
    const mes = (d) => (d || "").slice(0, 7), agora = hojeISO().slice(0, 7);
    const ant = new Date(); ant.setMonth(ant.getMonth() - 1); const mesAnt = ant.toISOString().slice(0, 7);
    const soma = (l) => l.reduce((a, x) => a + x.comissao, 0);
    const porMes = {}; itens.forEach(x => { const m = mes(x.data); if (m) porMes[m] = (porMes[m] || 0) + x.comissao; });
    const meses = Object.keys(porMes).sort().slice(-12), max = Math.max(1, ...meses.map(m => porMes[m]));
    const porLoja = {}; itens.filter(x => mes(x.data) === agora).forEach(x => porLoja[x.loja || "Outra"] = (porLoja[x.loja || "Outra"] || 0) + x.comissao);
    const porProd = {}; itens.forEach(x => { const k = x.produto || "(sem nome)"; porProd[k] = porProd[k] || { n: 0, v: 0, loja: x.loja }; porProd[k].n++; porProd[k].v += x.comissao; });
    const top = Object.entries(porProd).sort((a, b) => b[1].v - a[1].v).slice(0, 10);
    const nomeMes = (m) => new Date(m + "-15").toLocaleString("pt-BR", { month: "short" }).replace(".", "");
    $("#res").innerHTML = itens.length ? `
      <div class="grade g4">
        <div class="card"><div class="rot">Comissão este mês</div><div class="num">${real(soma(itens.filter(x => mes(x.data) === agora)))}</div></div>
        <div class="card"><div class="rot">Mês passado</div><div class="num">${real(soma(itens.filter(x => mes(x.data) === mesAnt)))}</div></div>
        <div class="card"><div class="rot">A confirmar</div><div class="num">${real(soma(itens.filter(x => x.status === "pendente")))}</div></div>
        <div class="card"><div class="rot">Vendas este mês</div><div class="num">${itens.filter(x => mes(x.data) === agora).length}</div></div>
      </div><div class="esp"></div>
      <div class="grade g2 quebra">
        <div class="card"><h2>Comissão por mês</h2><div class="barras">${meses.map(m => `<div><b>${Math.round(porMes[m])}</b><i style="height:${Math.round(porMes[m] / max * 100)}%"></i><small>${nomeMes(m)}</small></div>`).join("")}</div></div>
        <div class="card"><h2>Por loja (este mês)</h2>${Object.entries(porLoja).sort((a, b) => b[1] - a[1]).map(([l, v]) => `<div class="item"><div class="corpo">${lojaTag(l)}</div><b>${real(v)}</b></div>`).join("") || '<div class="vazio">Nada neste mês ainda.</div>'}</div>
      </div><div class="esp"></div>
      ${desempenhoHTML()}
      <div class="card"><h2>Produtos que mais renderam</h2>${top.map(([p, x]) => `<div class="item"><div class="corpo"><div class="t">${esc(p)}</div><div class="d">${lojaTag(x.loja)} • ${x.n} venda(s)</div></div><b>${real(x.v)}</b></div>`).join("")}</div>`
      : '<div class="card vazio">Importe um relatório para ver suas comissões.</div>';
    $("#importados").innerHTML = dados.importados.slice(0, 8).map(i => `<div class="item"><div class="corpo"><div class="t">${esc(i.arquivo)}</div><div class="d">${lojaTag(i.loja)} • ${i.linhas} linha(s) • ${dataBR(i.quando)}</div></div></div>`).join("") || '<div class="vazio">Nenhum relatório importado.</div>';
  };
  el.innerHTML = `<h1>Comissões</h1><p class="sub">Baixe o relatório de comissões no site de afiliados de cada loja e importe aqui. Pode importar o mesmo período de novo: o painel não duplica.</p>
  <div class="grade g2 quebra"><div class="card"><h2>Importar relatório</h2>
    <label>Loja</label><div class="chips" id="loja"><span class="chip on" data-v="">Detectar sozinho</span>${LOJAS.map(l => `<span class="chip" data-v="${l}">${l}</span>`).join("")}</div>
    <input type="file" id="arq" accept=".csv,.txt,.xlsx,.xls" class="esconde"><button class="bt cheio" id="bt-arq">📄 Escolher arquivo (CSV ou Excel)</button>
    <p class="rot"><b>Shopee:</b> Afiliados → Relatório de conversões → Exportar. <b>Mercado Livre:</b> Afiliados → Relatórios → Baixar. <b>Amazon:</b> Associados → Relatórios → Relatório de ganhos → Baixar. <b>AliExpress:</b> Portals → Relatórios → Pedidos → Exportar.</p></div>
    <div class="card"><h2>Importados</h2><div id="importados"></div></div></div><div class="esp"></div><div id="res"></div>`;
  let loja = "";
  $$("#loja .chip").forEach(c => c.onclick = () => { loja = c.dataset.v; $$("#loja .chip").forEach(x => x.classList.toggle("on", x === c)); });
  $("#bt-arq").onclick = () => $("#arq").click();
  $("#arq").onchange = () => tentar(async () => {
    const arq = $("#arq").files[0]; if (!arq) return;
    const r = interpretar(await lerPlanilha(arq), arq.name);
    const lj = loja || r.loja; if (!lj) throw new Error("Não reconheci a loja desse relatório. Escolha a loja acima e importe de novo.");
    const chave = (x) => x.pedido ? `${lj}|${x.pedido}|${x.produto}` : `${lj}|${x.data}|${x.produto}|${x.comissao}|${x.n}`;
    const novos = new Map(dados.itens.map(x => [x.chave, x]));
    let n = 0; r.itens.forEach(x => { x.loja = lj; x.chave = chave(x); delete x.n; if (!novos.has(x.chave)) n++; novos.set(x.chave, x); });
    dados.itens = [...novos.values()].sort((a, b) => (b.data || "").localeCompare(a.data || ""));
    dados.importados.unshift({ arquivo: arq.name, loja: lj, linhas: r.itens.length, quando: new Date().toISOString() });
    dados.importados = dados.importados.slice(0, 30);
    await gravarArq("central/comissoes.json", dados, "Comissões " + lj);
    avisar(`✅ ${r.itens.length} linha(s) de ${lj} (${n} nova(s))`); $("#arq").value = ""; desenhar();
  });
  desenhar();
};

// ------------------------------------------------------------------ CONFIGURAÇÕES
TELAS.config = async (el) => {
  el.innerHTML = `<h1>Configurações</h1><p class="sub">A chave fica guardada só neste aparelho.</p>
  <div class="card"><p class="rot">No Telegram, toque e segure o link da mensagem 🔑 → <b>Copiar</b>. Depois toque no botão abaixo.</p>
    <button class="bt cheio" id="bt-colar-chave" style="margin:0 0 14px">📋 Colar link e entrar</button>
    <label>Ou cole aqui a chave ou o link</label><input id="token" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_… ou https://…#chave=…" value="">
    <button class="bt leve" id="bt-salvar">Salvar e testar</button></div><div class="esp"></div>
  <div class="card"><h2>Instalar no celular</h2><p class="rot">iPhone: Safari → Compartilhar → <b>Adicionar à Tela de Início</b>. Android: menu ⋮ → <b>Instalar app</b>. No Android dá para mandar ofertas direto pelo botão Compartilhar das lojas.</p></div>`;
  $("#bt-colar-chave").onclick = async (ev) => {
    try { $("#token").value = await navigator.clipboard.readText(); } catch { avisar("Não consegui ler. Toque e segure no campo abaixo → Colar.", true); return; }
    $("#bt-salvar").click();
  };
  $("#bt-salvar").onclick = (ev) => tentar(async () => {
    const t = ($("#token").value.match(/github_pat_\w+/) || [""])[0];   // aceita a chave ou o link inteiro da mensagem
    if (!t) throw new Error("Cole a chave (github_pat_…) ou o link da mensagem do Telegram.");
    guardar("token", t); $("#token").value = t; await gh("/actions/workflows/robo.yml"); avisar("✅ Chave funcionando!");
    await carregar(); location.hash = "dashboard";
  }, ev.currentTarget);
};

// ------------------------------------------------------------------ início
(async function iniciar() {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (/^github_pat_\w+$/.test(hash.get("chave") || "")) { guardar("token", hash.get("chave")); history.replaceState(null, "", location.pathname + "#dashboard"); avisar("✅ Painel configurado!"); }
  const q = new URLSearchParams(location.search);   // compartilhado de um app (Android)
  const comp = [q.get("title"), q.get("text"), q.get("url")].filter(Boolean).join("\n");
  if (comp) { sessionStorage.setItem("enviar_texto", comp); history.replaceState(null, "", location.pathname + "#enviar"); }
  const tk = String(guardado("token", "")).match(/github_pat_\w+/);   // conserta chave salva junto com o link
  if (tk) guardar("token", tk[0]); else if (guardado("token", "")) guardar("token", "");
  D.config = mesclar(PADRAO, {});
  if (guardado("token", "")) { try { await carregar(); } catch (e) { avisar("❌ " + e.message, true); } }
  abrir();
  setInterval(carregarRodadas, 60000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
})();
