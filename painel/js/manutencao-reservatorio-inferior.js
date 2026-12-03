// Os operadores autorizados ficam em js/config.js (campo operadoresAutorizados).
const CONFIG = window.HYDROMONITOR_CONFIG || {};
const OPERADORES_AUTORIZADOS = Array.isArray(CONFIG.operadoresAutorizados) ? CONFIG.operadoresAutorizados : [];
const SERVIDOR_BASE_URL = String(CONFIG.servidorBaseUrl || "").replace(/\/$/, "");
const ESP32_INFERIOR_BASE_URL = String(CONFIG.espInferiorBaseUrl || "http://192.168.0.98").replace(/\/$/, "");
const API_CONFERENCIA = `${SERVIDOR_BASE_URL}/api/conferencia-operacional`;
const API_AVISOS = `${SERVIDOR_BASE_URL}/api/avisos-operacionais`;

const ids = [
  "operadorResponsavel", "estadoServidor", "mensagemGlobal", "nivelSuperior", "volumeSuperior",
  "sensorSuperior", "leituraSuperior", "nivelInferior", "volumeInferior", "sensorInferior",
  "leituraInferior", "estadoConferencia", "detalheConferencia", "observacaoConferencia",
  "contadorConferencia", "confirmarConferencia", "comunicacaoBomba", "estadoRealBomba",
  "cronometroBomba", "estadoComando", "estadoSupervisao", "numeroPartidas", "ultimoCiclo",
  "tempoAlerta", "tempoBloqueio", "tempoDescanso", "protecaoAutomatica", "motivoBloqueio",
  "bloquearBomba", "liberarBomba", "mensagemAviso", "contadorAviso", "publicarAviso",
  "listaAvisos", "totalAvisos"
];
const elementos = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
let dadosSuperior = null;
let dadosInferior = null;
let recebidoInferiorEm = 0;

function operadorAtual() {
  const operador = elementos.operadorResponsavel.value;
  if (!OPERADORES_AUTORIZADOS.includes(operador)) throw new Error("Selecione um operador autorizado.");
  return operador;
}

function mostrarMensagem(texto, sucesso = false) {
  elementos.mensagemGlobal.textContent = texto;
  elementos.mensagemGlobal.className = `mensagem visivel ${sucesso ? "sucesso" : "erro"}`;
}

function marcarServidor(online) {
  elementos.estadoServidor.textContent = online ? "Servidor disponível" : "Servidor indisponível";
  elementos.estadoServidor.className = `estado ${online ? "estado-ok" : "estado-pendente"}`;
}

function formatarLitros(valor) {
  return Number.isFinite(Number(valor))
    ? `${Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} L`
    : "-- L";
}

function formatarDataHora(valor) {
  const data = new Date(valor);
  return valor && !Number.isNaN(data.getTime())
    ? data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" })
    : "Horário indisponível";
}

function formatarTempo(segundos) {
  const total = Math.max(0, Math.floor(Number(segundos) || 0));
  return [Math.floor(total / 3600), Math.floor(total % 3600 / 60), total % 60]
    .map((valor) => String(valor).padStart(2, "0"))
    .join(":");
}

function requisitar(url, opcoes = {}) {
  return window.HydroMonitorTempoReal.requisitarJson(url, opcoes, 5000);
}

function renderizarReservatorio(dados, prefixo) {
  const valido = dados
    && dados.leituraSensorValida !== false
    && !dados.falhaSensor
    && Number.isFinite(Number(dados.nivel));
  elementos[`nivel${prefixo}`].textContent = valido ? `${Number(dados.nivel).toFixed(0)}%` : "--%";
  elementos[`volume${prefixo}`].textContent = valido ? formatarLitros(dados.volume) : "-- L";
  const estado = elementos[`sensor${prefixo}`];
  estado.textContent = !dados ? "Sem comunicação" : valido ? "Sensor operacional" : "Sensor indisponível";
  estado.className = `estado ${valido ? "estado-ok" : "estado-pendente"}`;
  elementos[`leitura${prefixo}`].textContent = dados
    ? `Última comunicação: ${new Date().toLocaleTimeString("pt-BR")}`
    : "Sem leitura";
}

function atualizarCronometro() {
  if (!dadosInferior) {
    elementos.cronometroBomba.textContent = "Indisponível";
    return;
  }
  const ligada = Boolean(dadosInferior.bombaPocoArtesiano);
  const base = Number(ligada
    ? dadosInferior.tempoBombaPocoArtesianoSegundos
    : dadosInferior.tempoUltimoCicloSegundos ?? dadosInferior.tempoBombaPocoArtesianoSegundos) || 0;
  const adicional = ligada ? Math.floor((Date.now() - recebidoInferiorEm) / 1000) : 0;
  elementos.cronometroBomba.textContent = formatarTempo(base + adicional);
}

function renderizarBomba(dados) {
  const online = Boolean(dados);
  elementos.comunicacaoBomba.textContent = online ? "ESP32 conectado" : "Sem comunicação";
  elementos.comunicacaoBomba.className = `estado ${online ? "estado-ok" : "estado-pendente"}`;
  elementos.bloquearBomba.disabled = !online || dados.bloqueioManual || dados.bloqueioAutomatico;
  elementos.liberarBomba.disabled = !online || (!dados.bloqueioManual && !dados.bloqueioAutomatico);
  if (!online) {
    ["estadoRealBomba", "estadoComando", "estadoSupervisao", "numeroPartidas", "ultimoCiclo",
      "tempoAlerta", "tempoBloqueio", "tempoDescanso", "protecaoAutomatica"]
      .forEach((id) => { elementos[id].textContent = "Indisponível"; });
    elementos.cronometroBomba.textContent = "Indisponível";
    elementos.motivoBloqueio.textContent = "Nenhum dado recebido";
    return;
  }
  elementos.estadoRealBomba.textContent = dados.bombaPocoArtesiano ? "Bomba ligada" : "Bomba desligada";
  elementos.estadoComando.textContent = dados.comandoBombaLiberado ? "COMANDO LIBERADO" : "COMANDO BLOQUEADO";
  elementos.estadoSupervisao.textContent = String(dados.estadoSupervisaoBomba || "Indisponível").replaceAll("_", " ");
  elementos.numeroPartidas.textContent = String(dados.numeroPartidasPeriodo ?? 0);
  elementos.ultimoCiclo.textContent = formatarTempo(dados.tempoUltimoCicloSegundos);
  elementos.tempoAlerta.textContent = formatarTempo(dados.tempoRestanteParaAlerta);
  elementos.tempoBloqueio.textContent = formatarTempo(dados.tempoRestanteParaBloqueio);
  elementos.tempoDescanso.textContent = formatarTempo(dados.tempoRestanteDescanso);
  elementos.protecaoAutomatica.textContent = dados.protecaoAutomaticaHabilitada ? "Habilitada" : "Desabilitada";
  elementos.motivoBloqueio.textContent = dados.motivoBloqueio || "Nenhum";
  atualizarCronometro();
}

function renderizarConferencia(dados) {
  if (dados.conferenciaHoje && dados.ultimaConferencia) {
    elementos.estadoConferencia.textContent = "Conferência realizada hoje";
    elementos.estadoConferencia.className = "estado estado-ok";
    elementos.detalheConferencia.textContent = `${dados.ultimaConferencia.operador} · ${formatarDataHora(dados.ultimaConferencia.dataHora)}${dados.ultimaConferencia.observacao ? ` · ${dados.ultimaConferencia.observacao}` : ""}`;
  } else {
    elementos.estadoConferencia.textContent = "Pendente";
    elementos.estadoConferencia.className = "estado estado-pendente";
    elementos.detalheConferencia.textContent = "Nenhuma conferência registrada hoje.";
  }
}

function criarTexto(tag, texto, classe = "") {
  const elemento = document.createElement(tag);
  elemento.textContent = texto;
  if (classe) elemento.className = classe;
  return elemento;
}

function renderizarAvisos(avisos) {
  elementos.listaAvisos.replaceChildren();
  elementos.totalAvisos.textContent = `${avisos.length} ${avisos.length === 1 ? "ativo" : "ativos"}`;
  if (!avisos.length) {
    elementos.listaAvisos.append(criarTexto("p", "Nenhum aviso ativo."));
    return;
  }
  avisos.forEach((aviso) => {
    const item = document.createElement("article");
    item.className = "aviso-item";
    item.append(
      criarTexto("strong", aviso.mensagem),
      criarTexto("small", `Publicado por ${aviso.criadoPor} em ${formatarDataHora(aviso.criadoEm)}`)
    );
    const botao = criarTexto("button", "Marcar como resolvido");
    botao.type = "button";
    botao.addEventListener("click", () => encerrarAviso(aviso));
    item.append(botao);
    elementos.listaAvisos.append(item);
  });
}

async function atualizarServidorAgora() {
  const [conferencia, avisos] = await Promise.all([requisitar(API_CONFERENCIA), requisitar(API_AVISOS)]);
  window.HydroMonitorTempoReal.receber("conferencia", conferencia);
  window.HydroMonitorTempoReal.receber("avisos", avisos);
}

async function confirmarConferencia() {
  try {
    const operador = operadorAtual();
    const observacao = elementos.observacaoConferencia.value.trim();
    if (observacao.length > 200) throw new Error("A observação deve ter no máximo 200 caracteres.");
    const resumo = `Operador: ${operador}\nData/hora: ${new Date().toLocaleString("pt-BR")}\nNível superior: ${elementos.nivelSuperior.textContent}\nNível inferior: ${elementos.nivelInferior.textContent}\nObservação: ${observacao || "Sem observação"}`;
    if (!confirm(`Confirmar Conferência Operacional?\n\n${resumo}\n\nEsta ação não altera os níveis.`)) return;
    const dados = await requisitar(API_CONFERENCIA, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operador, observacao })
    });
    renderizarConferencia(dados);
    mostrarMensagem(dados.mensagem, true);
  } catch (erro) { mostrarMensagem(erro.message); }
}

async function comandarBomba(acao) {
  try {
    const operador = operadorAtual();
    if (!dadosInferior) throw new Error("ESP32 inferior sem comunicação.");
    const estado = dadosInferior.comandoBombaLiberado ? "COMANDO LIBERADO" : "COMANDO BLOQUEADO";
    const alerta = acao === "liberar" ? "\n\nATENÇÃO: ao liberar o comando, a boia poderá acionar a bomba imediatamente. Deseja continuar?" : "";
    if (!confirm(`Confirmar ${acao === "bloquear" ? "bloqueio" : "liberação"} do comando da bomba do poço?\n\nOperador: ${operador}\nAção: ${acao}\nEstado atual: ${estado}\nData/hora: ${new Date().toLocaleString("pt-BR")}${alerta}`)) return;
    const dados = await requisitar(`${ESP32_INFERIOR_BASE_URL}/api/bomba/${acao}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operador, motivo: `Comando manual por ${operador}`, origem: "painel-manutencao" })
    });
    window.HydroMonitorTempoReal.receber("inferior", dados);
    mostrarMensagem(dados.mensagem || "Comando recebido pelo ESP32.", true);
  } catch (erro) { mostrarMensagem(erro.message); }
}

async function publicarAviso() {
  try {
    const operador = operadorAtual();
    const mensagem = elementos.mensagemAviso.value.trim();
    if (!mensagem) throw new Error("Informe a mensagem do aviso.");
    if (!confirm(`Publicar o aviso?\n\n${mensagem}\n\nOperador: ${operador}`)) return;
    const dados = await requisitar(API_AVISOS, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operador, mensagem })
    });
    elementos.mensagemAviso.value = "";
    elementos.contadorAviso.textContent = "0";
    mostrarMensagem(dados.mensagem, true);
    await atualizarServidorAgora();
  } catch (erro) { mostrarMensagem(erro.message); }
}

async function encerrarAviso(aviso) {
  try {
    const operador = operadorAtual();
    if (!confirm(`Marcar como resolvido?\n\n${aviso.mensagem}`)) return;
    const dados = await requisitar(`${API_AVISOS}/encerrar`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: aviso.id, operador })
    });
    mostrarMensagem(dados.mensagem, true);
    await atualizarServidorAgora();
  } catch (erro) { mostrarMensagem(erro.message); }
}

window.addEventListener("hydromonitor:dados", ({ detail }) => {
  if (detail.fonte === "superior") {
    dadosSuperior = detail.dados;
    renderizarReservatorio(dadosSuperior, "Superior");
  }
  if (detail.fonte === "inferior") {
    dadosInferior = detail.dados;
    recebidoInferiorEm = detail.recebidoEm;
    renderizarReservatorio(dadosInferior, "Inferior");
    renderizarBomba(dadosInferior);
  }
  if (detail.fonte === "conferencia") renderizarConferencia(detail.dados);
  if (detail.fonte === "avisos") renderizarAvisos(Array.isArray(detail.dados.avisos) ? detail.dados.avisos : []);
});

window.addEventListener("hydromonitor:comunicacao", ({ detail }) => {
  if (detail.fonte === "servidor") marcarServidor(detail.online);
  if (!detail.online && detail.fonte === "superior") {
    dadosSuperior = null;
    renderizarReservatorio(null, "Superior");
  }
  if (!detail.online && detail.fonte === "inferior") {
    dadosInferior = null;
    renderizarReservatorio(null, "Inferior");
    renderizarBomba(null);
  }
});

window.addEventListener("hydromonitor:segundo", atualizarCronometro);

OPERADORES_AUTORIZADOS.forEach((nome) => {
  const opcao = document.createElement("option");
  opcao.value = nome;
  opcao.textContent = nome;
  elementos.operadorResponsavel.append(opcao);
});
document.querySelectorAll("[data-aviso]").forEach((botao) => botao.addEventListener("click", () => {
  elementos.mensagemAviso.value = botao.dataset.aviso;
  elementos.contadorAviso.textContent = String(elementos.mensagemAviso.value.length);
}));
elementos.mensagemAviso.addEventListener("input", () => {
  elementos.contadorAviso.textContent = String(elementos.mensagemAviso.value.length);
});
elementos.observacaoConferencia.addEventListener("input", () => {
  elementos.contadorConferencia.textContent = String(elementos.observacaoConferencia.value.length);
});
elementos.confirmarConferencia.addEventListener("click", confirmarConferencia);
elementos.publicarAviso.addEventListener("click", publicarAviso);
elementos.bloquearBomba.addEventListener("click", () => comandarBomba("bloquear"));
elementos.liberarBomba.addEventListener("click", () => comandarBomba("liberar"));

document.querySelectorAll("[data-esp-link]").forEach((link) => {
  const base = link.dataset.espLink === "superior" ? CONFIG.espSuperiorBaseUrl : CONFIG.espInferiorBaseUrl;
  if (base) link.href = `${String(base).replace(/\/$/, "")}/`;
});

renderizarReservatorio(null, "Superior");
renderizarReservatorio(null, "Inferior");
renderizarBomba(null);
