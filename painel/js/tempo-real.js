(() => {
  "use strict";

  const CONFIG = window.HYDROMONITOR_CONFIG || {};
  const SERVIDOR_BASE = String(CONFIG.servidorBaseUrl || "").replace(/\/$/, "");
  const ESP_SUPERIOR_BASE = String(CONFIG.espSuperiorBaseUrl || "http://192.168.0.95").replace(/\/$/, "");
  const ESP_INFERIOR_BASE = String(CONFIG.espInferiorBaseUrl || "http://192.168.0.98").replace(/\/$/, "");
  const EXIBIR_CENTRAL_STATUS = CONFIG.exibirCentralStatus !== false;
  const EMITIR_ALERTAS_INTERFACE = CONFIG.emitirAlertasInterface !== false;

  const FONTES = {
    superior: { nome: "ESP Superior", url: `${ESP_SUPERIOR_BASE}/dados`, intervalo: 2000, timeout: 1800 },
    inferior: { nome: "ESP Inferior", url: `${ESP_INFERIOR_BASE}/dados`, intervalo: 2000, timeout: 1800 },
    servidor: { nome: "Servidor", intervalo: 5000, timeout: 4000 }
  };
  const LIMITE_FALHAS_OFFLINE = 3;
  const LIMITES_NIVEL_COMPATIVEIS = { critico: 15, atencao: 40 };
  const DURACAO_ALERTA = { INFO: 5000, ATENCAO: 8500, CRITICO: 14000, EMERGENCIA: 20000 };
  const estadoComunicacao = Object.fromEntries(Object.keys(FONTES).map((fonte) => [fonte, { estado: "verificando", falhas: 0 }]));
  const estadoAnterior = {};
  const ultimoSom = new Map();
  const preferencias = { som: localStorage.getItem("hydromonitor-alertas-sonoros") !== "desligado" };
  let contextoAudio = null;
  let somEmExecucao = false;
  let interfaceCriada = false;

  const ALERTAS = {
    bombaLigou: ["INFO", "Bomba ligada", "A bomba do poço artesiano entrou em funcionamento.", "info"],
    bombaDesligou: ["INFO", "Bomba desligada", "A bomba do poço artesiano foi desligada.", "info"],
    bombaBloqueada: ["ATENCAO", "Comando da bomba bloqueado", "O comando da boia foi bloqueado.", "atencao"],
    bombaLiberada: ["INFO", "Comando da bomba liberado", "O comando da boia foi liberado.", "info"],
    nivelSuperiorAtencao: ["ATENCAO", "Nível superior em atenção", "O reservatório superior entrou na faixa de atenção.", "atencao"],
    nivelSuperiorCritico: ["CRITICO", "Nível superior crítico", "O reservatório superior atingiu nível crítico.", "critico"],
    nivelSuperiorReservaEmergencia: ["EMERGENCIA", "Reserva de emergência superior", "O reservatório superior entrou na reserva de emergência.", "emergencia"],
    nivelSuperiorNormalizado: ["INFO", "Nível superior normalizado", "O reservatório superior retornou à faixa normal.", "info"],
    nivelInferiorAtencao: ["ATENCAO", "Nível inferior em atenção", "O reservatório inferior entrou na faixa de atenção.", "atencao"],
    nivelInferiorCritico: ["CRITICO", "Nível inferior crítico", "O reservatório inferior atingiu nível crítico.", "critico"],
    nivelInferiorReservaEmergencia: ["EMERGENCIA", "Reserva de emergência inferior", "O reservatório inferior entrou na reserva de emergência.", "emergencia"],
    nivelInferiorNormalizado: ["INFO", "Nível inferior normalizado", "O reservatório inferior retornou à faixa normal.", "info"],
    espSuperiorOffline: ["ATENCAO", "ESP Superior offline", "A comunicação com o ESP32 Superior foi perdida.", "atencao"],
    espSuperiorOnline: ["INFO", "ESP Superior online", "A comunicação com o ESP32 Superior foi restabelecida.", "info"],
    espInferiorOffline: ["ATENCAO", "ESP Inferior offline", "A comunicação com o ESP32 Inferior foi perdida.", "atencao"],
    espInferiorOnline: ["INFO", "ESP Inferior online", "A comunicação com o ESP32 Inferior foi restabelecida.", "info"],
    servidorOffline: ["ATENCAO", "Servidor indisponível", "A comunicação com o servidor HydroMonitor foi perdida.", "atencao"],
    servidorOnline: ["INFO", "Servidor disponível", "A comunicação com o servidor HydroMonitor foi restabelecida.", "info"],
    primeiroAvisoTempoBomba: ["ATENCAO", "Tempo de bomba em atenção", "A bomba atingiu o primeiro aviso de tempo em operação.", "atencao"],
    avisoElevadoTempoBomba: ["ATENCAO", "Tempo elevado de bomba", "A bomba permanece ligada por tempo elevado.", "atencao"],
    avisoCriticoTempoBomba: ["CRITICO", "Tempo crítico de bomba", "O tempo de operação da bomba entrou na faixa crítica.", "critico"],
    limiteTempoBombaAtingido: ["EMERGENCIA", "Limite de tempo atingido", "A bomba atingiu o limite de tempo configurado.", "emergencia"],
    corteAutomaticoExecutado: ["EMERGENCIA", "Proteção automática atuou", "O comando da bomba foi cortado automaticamente.", "emergencia"]
  };

  function criarInterface() {
    if (!EXIBIR_CENTRAL_STATUS || interfaceCriada || !document.body) return;
    interfaceCriada = true;
    const alertas = document.createElement("section");
    alertas.id = "hmAlertas";
    alertas.className = "hm-alertas";
    alertas.setAttribute("aria-live", "polite");
    alertas.setAttribute("aria-label", "Alertas do HydroMonitor");

    const status = document.createElement("aside");
    status.className = "hm-status";
    status.innerHTML = `<button class="hm-status__botao" type="button" aria-expanded="false" aria-controls="hmStatusPainel">Status</button>
      <div id="hmStatusPainel" class="hm-status__painel" hidden>
        <h2 class="hm-status__titulo">Comunicação e alertas</h2>
        ${Object.entries(FONTES).map(([fonte, config]) => `<div class="hm-status__linha"><span>${config.nome}</span><strong class="hm-status__estado" data-fonte="${fonte}" data-estado="verificando">Verificando</strong></div>`).join("")}
        <button id="hmAlternarSom" class="hm-status__som" type="button"></button>
        <p id="hmAudioAviso" class="hm-status__audio-aviso" hidden>Toque para ativar os alertas sonoros</p>
      </div>`;
    document.body.append(alertas, status);
    const botaoStatus = status.querySelector(".hm-status__botao");
    const painel = status.querySelector(".hm-status__painel");
    botaoStatus.addEventListener("click", () => {
      painel.hidden = !painel.hidden;
      botaoStatus.setAttribute("aria-expanded", String(!painel.hidden));
      if (!painel.hidden) tentarAtivarAudio();
    });
    status.querySelector("#hmAlternarSom").addEventListener("click", () => {
      preferencias.som = !preferencias.som;
      localStorage.setItem("hydromonitor-alertas-sonoros", preferencias.som ? "ligado" : "desligado");
      atualizarControleSom();
      if (preferencias.som) tentarAtivarAudio();
    });
    atualizarControleSom();
    atualizarTodosStatus();
  }

  function atualizarControleSom() {
    const botao = document.getElementById("hmAlternarSom");
    if (botao) botao.textContent = `Alertas sonoros: ${preferencias.som ? "Ligado" : "Desligado"}`;
  }

  function atualizarTodosStatus() {
    Object.entries(estadoComunicacao).forEach(([fonte, estado]) => atualizarStatusVisual(fonte, estado.estado));
  }

  function atualizarStatusVisual(fonte, estado) {
    const elemento = document.querySelector(`[data-fonte="${fonte}"]`);
    const textoEstado = estado === "online" ? "Online" : estado === "offline" ? "Offline" : "Verificando";
    if (elemento) {
      elemento.dataset.estado = estado;
      elemento.textContent = textoEstado;
    }
    document.querySelectorAll(`[data-esp-fonte="${fonte}"]`).forEach((atalho) => {
      const nome = fonte === "superior" ? "ESP32 Superior" : "ESP32 Inferior";
      atalho.dataset.estado = estado;
      atalho.querySelector("[data-esp-estado]").textContent = textoEstado;
      atalho.setAttribute("aria-label", `${nome}: ${textoEstado.toLocaleLowerCase("pt-BR")}`);
      atalho.title = `${nome} · ${textoEstado}`;
    });
  }

  async function tentarAtivarAudio() {
    if (!preferencias.som) return false;
    try {
      contextoAudio ||= new (window.AudioContext || window.webkitAudioContext)();
      if (contextoAudio.state === "suspended") await contextoAudio.resume();
      const ativo = contextoAudio.state === "running";
      const aviso = document.getElementById("hmAudioAviso");
      if (aviso) aviso.hidden = ativo;
      return ativo;
    } catch {
      const aviso = document.getElementById("hmAudioAviso");
      if (aviso) aviso.hidden = false;
      return false;
    }
  }

  async function tocarSom(tipo) {
    if (!preferencias.som || somEmExecucao) return;
    const agora = Date.now();
    if (agora - (ultimoSom.get(tipo) || 0) < 4000) return;
    if (!(await tentarAtivarAudio())) return;
    ultimoSom.set(tipo, agora);
    somEmExecucao = true;
    const tons = {
      info: [[660,.09]],
      atencao: [[620,.11],[780,.13]],
      critico: [[440,.16],[660,.16],[440,.18]],
      emergencia: [[330,.22],[520,.22],[330,.25],[520,.28]]
    }[tipo] || [[660,.09]];
    let inicio = contextoAudio.currentTime;
    tons.forEach(([frequencia, duracao]) => {
      const oscilador = contextoAudio.createOscillator();
      const ganho = contextoAudio.createGain();
      oscilador.type = tipo === "emergencia" ? "square" : "sine";
      oscilador.frequency.value = frequencia;
      ganho.gain.setValueAtTime(0.0001, inicio);
      ganho.gain.exponentialRampToValueAtTime(tipo === "emergencia" ? .12 : .065, inicio + .018);
      ganho.gain.exponentialRampToValueAtTime(.0001, inicio + duracao);
      oscilador.connect(ganho).connect(contextoAudio.destination);
      oscilador.start(inicio);
      oscilador.stop(inicio + duracao);
      inicio += duracao + .055;
    });
    window.setTimeout(() => { somEmExecucao = false; }, Math.max(350, (inicio - contextoAudio.currentTime) * 1000));
  }

  function mostrarAlerta(evento) {
    const area = document.getElementById("hmAlertas");
    if (!area) return;
    const item = document.createElement("article");
    item.className = "hm-alerta";
    item.dataset.prioridade = evento.prioridade;
    const titulo = document.createElement("strong");
    titulo.textContent = evento.titulo;
    const mensagem = document.createElement("p");
    mensagem.textContent = evento.mensagem;
    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.setAttribute("aria-label", "Fechar alerta");
    fechar.textContent = "×";
    fechar.addEventListener("click", () => item.remove());
    item.append(titulo, mensagem, fechar);
    area.prepend(item);
    while (area.children.length > 4) area.lastElementChild.remove();
    window.setTimeout(() => item.remove(), DURACAO_ALERTA[evento.prioridade] || DURACAO_ALERTA.INFO);
  }

  function emitirAlerta(tipo, dados = {}) {
    if (!EMITIR_ALERTAS_INTERFACE) return null;
    const definicao = ALERTAS[tipo];
    if (!definicao) return null;
    const [prioridade, titulo, mensagem, som] = definicao;
    const evento = { tipo, prioridade, titulo, mensagem, timestamp: new Date().toISOString(), origem: dados.origem || "HydroMonitor", dados };
    mostrarAlerta(evento);
    tocarSom(som);
    window.dispatchEvent(new CustomEvent("hydromonitor:evento", { detail: evento }));
    return evento;
  }

  function estadoNivel(dados) {
    if (!dados || !Number.isFinite(Number(dados.nivel))) return null;
    const status = String(dados.statusNivel || dados.estadoNivel || dados.status || "").toUpperCase();
    if (dados.reservaEmergencia === true || status.includes("RESERVA_EMERGENCIA")) return "RESERVA_EMERGENCIA";
    if (dados.nivelCritico === true || dados.alertaNivelCritico === true || status.includes("CRITICO")) return "CRITICO";
    if (dados.nivelAtencao === true || dados.alertaNivel === true || status.includes("ATENCAO")) return "ATENCAO";
    const nivel = Number(dados.nivel);
    if (nivel < LIMITES_NIVEL_COMPATIVEIS.critico) return "CRITICO";
    if (nivel < LIMITES_NIVEL_COMPATIVEIS.atencao) return "ATENCAO";
    return "NORMAL";
  }

  function detectarNivel(fonte, atual, anterior) {
    const novo = estadoNivel(atual);
    const antigo = estadoNivel(anterior);
    if (!novo || !antigo || novo === antigo) return;
    const prefixo = fonte === "superior" ? "nivelSuperior" : "nivelInferior";
    const sufixo = { ATENCAO: "Atencao", CRITICO: "Critico", RESERVA_EMERGENCIA: "ReservaEmergencia", NORMAL: "Normalizado" }[novo];
    emitirAlerta(`${prefixo}${sufixo}`, { origem: FONTES[fonte].nome, nivel: Number(atual.nivel), estadoAnterior: antigo, estadoAtual: novo });
  }

  function detectarBomba(atual, anterior) {
    if (Boolean(atual.bombaPocoArtesiano) !== Boolean(anterior.bombaPocoArtesiano)) {
      emitirAlerta(atual.bombaPocoArtesiano ? "bombaLigou" : "bombaDesligou", { origem: "ESP Inferior", tempo: atual.tempoBombaPocoArtesianoSegundos ?? atual.tempoUltimoCicloSegundos });
    }
    if (Boolean(atual.comandoBombaLiberado) !== Boolean(anterior.comandoBombaLiberado)) {
      emitirAlerta(atual.comandoBombaLiberado ? "bombaLiberada" : "bombaBloqueada", { origem: "ESP Inferior", bloqueioManual: atual.bloqueioManual, bloqueioAutomatico: atual.bloqueioAutomatico });
    }
    const supervisao = String(atual.estadoSupervisaoBomba || "").toUpperCase();
    const supervisaoAnterior = String(anterior.estadoSupervisaoBomba || "").toUpperCase();
    if (supervisao && supervisao !== supervisaoAnterior) {
      if (["ATENCAO", "PRIMEIRO_AVISO"].includes(supervisao)) emitirAlerta("primeiroAvisoTempoBomba", { origem: "ESP Inferior", estadoSupervisaoBomba: supervisao });
      if (["TEMPO_ELEVADO", "PRE_BLOQUEIO"].includes(supervisao)) emitirAlerta("avisoElevadoTempoBomba", { origem: "ESP Inferior", estadoSupervisaoBomba: supervisao });
      if (supervisao === "CRITICO") emitirAlerta("avisoCriticoTempoBomba", { origem: "ESP Inferior", estadoSupervisaoBomba: supervisao });
      if (supervisao === "LIMITE_EXCEDIDO") emitirAlerta("limiteTempoBombaAtingido", { origem: "ESP Inferior", estadoSupervisaoBomba: supervisao });
    }
    if (atual.bloqueioAutomatico === true && anterior.bloqueioAutomatico !== true) {
      emitirAlerta("corteAutomaticoExecutado", { origem: "ESP Inferior", motivoBloqueio: atual.motivoBloqueio });
    }
  }

  function receber(fonte, dados) {
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) throw new Error(`Resposta inválida de ${fonte}.`);
    const anterior = estadoAnterior[fonte];
    if (anterior && (fonte === "superior" || fonte === "inferior")) detectarNivel(fonte, dados, anterior);
    if (anterior && fonte === "inferior") detectarBomba(dados, anterior);
    estadoAnterior[fonte] = dados;
    window.dispatchEvent(new CustomEvent("hydromonitor:dados", { detail: { fonte, dados, recebidoEm: Date.now() } }));
  }

  function mudarComunicacao(fonte, online) {
    const registro = estadoComunicacao[fonte];
    const anterior = registro.estado;
    registro.estado = online ? "online" : "offline";
    registro.falhas = online ? 0 : registro.falhas;
    atualizarStatusVisual(fonte, registro.estado);
    if (anterior !== registro.estado) {
      const eventos = {
        superior: online ? "espSuperiorOnline" : "espSuperiorOffline",
        inferior: online ? "espInferiorOnline" : "espInferiorOffline",
        servidor: online ? "servidorOnline" : "servidorOffline"
      };
      if (anterior !== "verificando" || !online) emitirAlerta(eventos[fonte], { origem: FONTES[fonte].nome });
      window.dispatchEvent(new CustomEvent("hydromonitor:comunicacao", { detail: { fonte, online, falhas: registro.falhas } }));
      if (!online) console.warn(`${FONTES[fonte].nome}: comunicação indisponível após ${registro.falhas} tentativas.`);
      if (online && anterior === "offline") console.info(`${FONTES[fonte].nome}: comunicação restabelecida.`);
    }
  }

  function registrarSucesso(fonte) { mudarComunicacao(fonte, true); }
  function registrarFalha(fonte) {
    const registro = estadoComunicacao[fonte];
    registro.falhas += 1;
    if (registro.falhas >= LIMITE_FALHAS_OFFLINE && registro.estado !== "offline") mudarComunicacao(fonte, false);
  }

  async function requisitarJson(url, opcoes = {}, timeout = 4000) {
    const controlador = new AbortController();
    const temporizador = window.setTimeout(() => controlador.abort(), timeout);
    try {
      const resposta = await fetch(url, { cache: "no-store", ...opcoes, signal: controlador.signal });
      let dados;
      try { dados = await resposta.json(); } catch { throw new Error("Resposta JSON inválida."); }
      if (!resposta.ok) throw new Error(dados?.mensagem || `Erro HTTP ${resposta.status}.`);
      if (!dados || typeof dados !== "object" || Array.isArray(dados)) throw new Error("Resposta JSON inválida.");
      return dados;
    } finally {
      window.clearTimeout(temporizador);
    }
  }

  async function consultarEsp(fonte) {
    const config = FONTES[fonte];
    try {
      const dados = await requisitarJson(config.url, {}, config.timeout);
      registrarSucesso(fonte);
      receber(fonte, dados);
    } catch { registrarFalha(fonte); }
  }

  async function consultarServidor() {
    try {
      const [conferencia, avisos] = await Promise.all([
        requisitarJson(`${SERVIDOR_BASE}/api/conferencia-operacional`, {}, FONTES.servidor.timeout),
        requisitarJson(`${SERVIDOR_BASE}/api/avisos-operacionais`, {}, FONTES.servidor.timeout)
      ]);
      registrarSucesso("servidor");
      receber("conferencia", conferencia);
      receber("avisos", avisos);
    } catch { registrarFalha("servidor"); }
  }

  function agendar(tarefa, intervalo) {
    let ativo = true;
    const executar = async () => {
      if (!ativo) return;
      await tarefa();
      window.setTimeout(executar, intervalo);
    };
    executar();
    return () => { ativo = false; };
  }

  function iniciar() {
    criarInterface();
    agendar(() => consultarEsp("superior"), FONTES.superior.intervalo);
    agendar(() => consultarEsp("inferior"), FONTES.inferior.intervalo);
    agendar(consultarServidor, FONTES.servidor.intervalo);
    agendar(async () => window.dispatchEvent(new CustomEvent("hydromonitor:segundo", { detail: { agora: Date.now() } })), 1000);
  }

  window.addEventListener("pointerdown", tentarAtivarAudio, { once: true, passive: true });
  window.addEventListener("keydown", tentarAtivarAudio, { once: true });
  window.HydroMonitorTempoReal = { iniciar, receber, emitirAlerta, tocarSom, requisitarJson, estadoComunicacao };
  window.addEventListener("DOMContentLoaded", iniciar, { once: true });
})();
