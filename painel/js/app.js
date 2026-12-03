const CAPACIDADE_RESERVATORIO = 30000;
const SUAVIDADE_NIVEL = 0.08;
const LIMIAR_PARADA_ANIMACAO = 0.02;

const CORES_NIVEIS_AGUA = [
  { nivel: 0, cor: [214, 52, 52] },
  { nivel: 30, cor: [232, 76, 46] },
  { nivel: 70, cor: [246, 169, 36] },
  { nivel: 100, cor: [11, 134, 220] }
];

const configuracaoReservatorios = {
  superior: {
    agua: document.getElementById("agua"),
    onda: document.getElementById("onda"),
    paradas: document.querySelectorAll("#aguaGrad stop"),
    barra: document.getElementById("barraNivel"),
    nivelTexto: document.getElementById("nivelTexto"),
    descricao: document.getElementById("descricaoNivel"),
    volume: document.getElementById("volumeTexto"),
    nivelTorre: document.getElementById("nivelTorreTexto"),
    status: document.getElementById("statusSuperior"),
    tempo: document.getElementById("tempoSuperior"),
    topo: 132,
    fundo: 286
  },
  inferior: {
    agua: document.getElementById("aguaInferior"),
    onda: document.getElementById("ondaInferior"),
    paradas: document.querySelectorAll("#aguaGradInferior stop"),
    barra: document.getElementById("barraNivelInferior"),
    nivelTexto: document.getElementById("nivelTextoInferior"),
    descricao: document.getElementById("descricaoNivelInferior"),
    volume: document.getElementById("volumeTextoInferior"),
    nivelTorre: document.getElementById("nivelTorreTextoInferior"),
    status: document.getElementById("statusInferior"),
    tempo: document.getElementById("tempoInferior"),
    operador: document.getElementById("operadorInferior"),
    topo: 490,
    fundo: 615
  }
};

const estadoReservatorios = {
  superior: {
    ultimoNivel: null,
    nivelAtualAnimado: 0,
    nivelAlvo: 0,
    frameAnimacao: null,
    ultimaAtualizacao: null,
    possuiDado: false,
    online: false
  },
  inferior: {
    ultimoNivel: null,
    nivelAtualAnimado: 0,
    nivelAlvo: 0,
    frameAnimacao: null,
    ultimaAtualizacao: null,
    possuiDado: false,
    online: false,
    atualizadoPor: null
  }
};

const statusTexto = document.getElementById("statusTexto");
const cardBombaRecalque = document.getElementById("cardBombaRecalque");
const bombaRecalqueTexto = document.getElementById("bombaRecalqueTexto");
const tempoBombaRecalque = document.getElementById("tempoBombaRecalque");
const cardBombaPoco = document.getElementById("cardBombaPoco");
const bombaPocoTexto = document.getElementById("bombaPocoTexto");
const tempoBombaPoco = document.getElementById("tempoBombaPoco");

const estadoBombas = {
  recalque: {
    ativo: false,
    card: cardBombaRecalque,
    fallbackDesde: null,
    recebidoEm: Date.now(),
    segundosBase: 0,
    semComunicacao: false,
    tempo: tempoBombaRecalque,
    texto: bombaRecalqueTexto
  },
  poco: {
    ativo: false,
    card: cardBombaPoco,
    fallbackDesde: null,
    recebidoEm: Date.now(),
    segundosBase: 0,
    semComunicacao: false,
    tempo: tempoBombaPoco,
    texto: bombaPocoTexto
  }
};

function limitarNivel(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) ? Math.max(0, Math.min(100, numero)) : null;
}

function limitarVolume(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero)
    ? Math.max(0, Math.min(CAPACIDADE_RESERVATORIO, numero))
    : null;
}

function formatarLitros(valor) {
  return Number.isFinite(valor)
    ? `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} L`
    : "-- L";
}

function interpolarCores(corInicial, corFinal, progresso) {
  return corInicial.map((canal, indice) =>
    Math.round(canal + (corFinal[indice] - canal) * progresso)
  );
}

function corRgb(cor) {
  return `rgb(${cor[0]}, ${cor[1]}, ${cor[2]})`;
}

function calcularCorAgua(nivel) {
  const nivelLimitado = limitarNivel(nivel) ?? 0;
  for (let indice = 0; indice < CORES_NIVEIS_AGUA.length - 1; indice += 1) {
    const inicio = CORES_NIVEIS_AGUA[indice];
    const fim = CORES_NIVEIS_AGUA[indice + 1];
    if (nivelLimitado >= inicio.nivel && nivelLimitado <= fim.nivel) {
      const progresso = (nivelLimitado - inicio.nivel) / (fim.nivel - inicio.nivel);
      return interpolarCores(inicio.cor, fim.cor, progresso);
    }
  }
  return CORES_NIVEIS_AGUA.at(-1).cor;
}

function aplicarCorAguaReservatorio(chave, nivel) {
  const config = configuracaoReservatorios[chave];
  const corBase = calcularCorAgua(nivel);
  const cores = [
    interpolarCores(corBase, [255, 255, 255], .18),
    interpolarCores(corBase, [255, 255, 255], .30),
    interpolarCores(corBase, [0, 64, 120], .10),
    interpolarCores(corBase, [0, 18, 52], .34)
  ];
  config.paradas.forEach((parada, indice) => {
    parada.style.stopColor = corRgb(cores[indice] || corBase);
  });
  if (config.onda) {
    config.onda.style.fill = corRgb(interpolarCores(corBase, [255, 255, 255], .58));
  }
}

function aplicarNivelSvgReservatorio(chave, nivel) {
  const config = configuracaoReservatorios[chave];
  const nivelLimitado = limitarNivel(nivel) ?? 0;
  const alturaTotal = config.fundo - config.topo;
  const altura = nivelLimitado * alturaTotal / 100;
  const y = config.fundo - altura;
  config.agua?.setAttribute("height", altura.toFixed(2));
  config.agua?.setAttribute("y", y.toFixed(2));
  if (config.onda) {
    if (chave === "superior") {
      config.onda.setAttribute("d", `M112 ${y.toFixed(2)} C135 ${(y - 8).toFixed(2)} 158 ${(y + 8).toFixed(2)} 181 ${y.toFixed(2)} S227 ${(y - 8).toFixed(2)} 250 ${y.toFixed(2)} S296 ${(y + 8).toFixed(2)} 319 ${y.toFixed(2)} S365 ${(y - 8).toFixed(2)} 388 ${y.toFixed(2)} L388 308 L112 308 Z`);
    } else {
      config.onda.setAttribute("d", `M112 ${y.toFixed(2)} C150 ${(y - 7).toFixed(2)} 188 ${(y + 7).toFixed(2)} 226 ${y.toFixed(2)} S302 ${(y - 7).toFixed(2)} 340 ${y.toFixed(2)} S370 ${(y + 5).toFixed(2)} 388 ${y.toFixed(2)} L388 630 L112 630 Z`);
    }
  }
  if (config.nivelTorre) config.nivelTorre.textContent = `${nivelLimitado.toFixed(0)}%`;
  aplicarCorAguaReservatorio(chave, nivelLimitado);
}

function animarNivelReservatorio(chave) {
  const estado = estadoReservatorios[chave];
  const diferenca = estado.nivelAlvo - estado.nivelAtualAnimado;
  if (Math.abs(diferenca) < LIMIAR_PARADA_ANIMACAO) {
    estado.nivelAtualAnimado = estado.nivelAlvo;
    aplicarNivelSvgReservatorio(chave, estado.nivelAtualAnimado);
    estado.frameAnimacao = null;
    return;
  }
  estado.nivelAtualAnimado += diferenca * SUAVIDADE_NIVEL;
  aplicarNivelSvgReservatorio(chave, estado.nivelAtualAnimado);
  estado.frameAnimacao = requestAnimationFrame(() => animarNivelReservatorio(chave));
}

function obterDescricaoNivel(nivel) {
  if (nivel >= 90) return "Reservatório cheio";
  if (nivel >= 70) return "Operação normal";
  if (nivel >= 40) return "Nível intermediário";
  if (nivel >= 15) return "Baixo nível";
  return "Abastecimento necessário";
}

function atualizarCardsReservatorio(chave, nivel, volume, descricao) {
  const config = configuracaoReservatorios[chave];
  config.barra.style.width = `${nivel}%`;
  config.nivelTexto.textContent = `${nivel.toFixed(0)}%`;
  config.volume.textContent = formatarLitros(volume);
  config.descricao.textContent = descricao || obterDescricaoNivel(nivel);
}

function atualizarNivelReservatorio(chave, nivelRecebido, opcoes = {}) {
  const nivel = limitarNivel(nivelRecebido);
  if (nivel === null) return;
  const estado = estadoReservatorios[chave];
  const volumeRecebido = limitarVolume(opcoes.volume);
  const volume = volumeRecebido ?? limitarVolume(nivel * CAPACIDADE_RESERVATORIO / 100);
  estado.ultimoNivel = nivel;
  estado.nivelAlvo = nivel;
  estado.ultimaAtualizacao = opcoes.atualizadoEm
    ? new Date(opcoes.atualizadoEm)
    : new Date();
  estado.possuiDado = true;
  estado.online = true;
  if (estado.frameAnimacao === null) {
    estado.frameAnimacao = requestAnimationFrame(() => animarNivelReservatorio(chave));
  }
  atualizarCardsReservatorio(chave, nivel, volume, opcoes.descricao);
}

function marcarReservatorioOffline(chave, semDados = false) {
  const estado = estadoReservatorios[chave];
  const config = configuracaoReservatorios[chave];
  estado.online = false;
  config.status.textContent = semDados ? "Sem dados" : "Offline";
  config.status.className = semDados ? "status-sem-dados" : "status-offline";
  if (!estado.possuiDado) {
    config.nivelTexto.textContent = "--%";
    config.volume.textContent = "-- L";
    config.descricao.textContent = chave === "inferior"
      ? "Aguardando primeira atualização"
      : "Aguardando leitura do sensor";
    config.nivelTorre.textContent = "--%";
  }
}

function formatarTempoDecorrido(data) {
  if (!(data instanceof Date) || Number.isNaN(data.getTime())) return "Sem atualização";
  const segundos = Math.max(0, Math.floor((Date.now() - data.getTime()) / 1000));
  if (segundos < 5) return "Atualizado agora";
  if (segundos < 60) return `Atualizado há ${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `Atualizado há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return `Atualizado há ${horas} h`;
}

function atualizarTempoDesdeLeitura() {
  Object.entries(estadoReservatorios).forEach(([chave, estado]) => {
    const config = configuracaoReservatorios[chave];
    config.tempo.textContent = formatarTempoDecorrido(estado.ultimaAtualizacao);
  });
}

function descricaoSuperior(dados, nivel) {
  if (dados.calibracaoValida === false) return "Calibração necessária";
  if (dados.dadoNivelCongelado) return "Último dado válido mantido";
  if (dados.falhaSensor) return "Leitura do sensor indisponível";
  if (dados.filtroConfirmando) return "Confirmando leitura";
  if (dados.reservaEmergencia) return "Reserva de emergência";
  return obterDescricaoNivel(nivel);
}

function campoExiste(objeto, campo) {
  return Object.prototype.hasOwnProperty.call(objeto || {}, campo);
}

function obterSegundosValidos(valor) {
  const segundos = Number(valor);
  return Number.isFinite(segundos) && segundos >= 0 ? Math.floor(segundos) : 0;
}

function formatarCronometro(segundos) {
  const total = obterSegundosValidos(segundos);
  return [
    Math.floor(total / 3600),
    Math.floor((total % 3600) / 60),
    total % 60
  ].map((parte) => String(parte).padStart(2, "0")).join(":");
}

function obterSegundosAtuaisBomba(bomba) {
  return bomba.ativo
    ? bomba.segundosBase + Math.floor((Date.now() - bomba.recebidoEm) / 1000)
    : bomba.segundosBase;
}

function renderizarBomba(bomba) {
  const container = bomba.tempo?.closest(".bomba-tempo");
  const rotuloTempo = container?.querySelector("span");
  bomba.card?.classList.toggle("bomba-ativa", bomba.ativo && !bomba.semComunicacao);
  bomba.card?.classList.toggle("bomba-sem-comunicacao", bomba.semComunicacao);
  if (bomba.semComunicacao) {
    bomba.texto.textContent = "Sem comunicação";
    if (container) container.hidden = true;
    bomba.tempo.textContent = "00:00:00";
    return;
  }
  bomba.texto.textContent = bomba.textoStatus || (bomba.ativo ? "Ligada" : "Desligada");
  if (rotuloTempo) rotuloTempo.textContent = bomba.ativo ? "Tempo em operação" : "Último tempo em operação";
  if (container) container.hidden = !bomba.ativo && bomba.segundosBase <= 0;
  bomba.tempo.textContent = formatarCronometro(obterSegundosAtuaisBomba(bomba));
}

function sincronizarBomba(chave, ativa, segundosRecebidos, tempoDisponivel) {
  const bomba = estadoBombas[chave];
  const agora = Date.now();
  bomba.semComunicacao = false;
  if (!ativa) {
    const tempoFinal = tempoDisponivel
      ? obterSegundosValidos(segundosRecebidos)
      : obterSegundosAtuaisBomba(bomba);
    bomba.ativo = false;
    bomba.fallbackDesde = null;
    bomba.recebidoEm = agora;
    bomba.segundosBase = tempoFinal;
  } else {
    if (tempoDisponivel) {
      bomba.segundosBase = obterSegundosValidos(segundosRecebidos);
      bomba.fallbackDesde = null;
    } else {
      if (!bomba.ativo || bomba.fallbackDesde === null) bomba.fallbackDesde = agora;
      bomba.segundosBase = Math.floor((agora - bomba.fallbackDesde) / 1000);
    }
    bomba.ativo = true;
    bomba.recebidoEm = agora;
  }
  renderizarBomba(bomba);
}

function atualizarBombasSuperior(dados) {
  sincronizarBomba(
    "recalque",
    Boolean(dados.bombaRecalque ?? dados.bomba ?? false),
    dados.tempoBombaRecalqueSegundos,
    campoExiste(dados, "tempoBombaRecalqueSegundos")
  );
}

function atualizarBombaPocoInferior(dados) {
  const bombaAtiva = Boolean(dados.bombaPocoArtesiano);
  const tempoRecebido = bombaAtiva
    ? dados.tempoBombaPocoArtesianoSegundos
    : dados.tempoUltimoCicloSegundos ?? dados.tempoBombaPocoArtesianoSegundos;
  sincronizarBomba("poco", bombaAtiva, tempoRecebido, Number.isFinite(Number(tempoRecebido)));
  bombaPocoTexto.title = "Fonte oficial: ESP32 Inferior";
  const supervisao = String(dados.estadoSupervisaoBomba || "").replaceAll("_", " ").toLowerCase();
  cardBombaPoco.classList.toggle("bomba-alerta-critico", ["CRITICO", "LIMITE_EXCEDIDO", "RELIGADA_DURANTE_DESCANSO"].includes(dados.estadoSupervisao));
  if (!dados.comandoBombaLiberado) {
    bombaPocoTexto.textContent = dados.bloqueioManual
      ? `Bloqueada manualmente${dados.operadorUltimoComando ? ` por ${dados.operadorUltimoComando}` : ""}`
      : "Bloqueada por proteção";
  } else if (dados.tempoRestanteDescanso > 0) {
    bombaPocoTexto.textContent = `Em descanso · ${formatarCronometro(dados.tempoRestanteDescanso)}`;
  } else if (dados.estadoSupervisao === "LIMITE_EXCEDIDO") {
    bombaPocoTexto.textContent = "INTERVENÇÃO NECESSÁRIA · limite excedido · bomba continua funcionando";
  } else if (dados.estadoSupervisao === "RELIGADA_DURANTE_DESCANSO") {
    bombaPocoTexto.textContent = "ALERTA · religada antes do fim do descanso";
  } else if (dados.estadoSupervisao === "CRITICO") {
    bombaPocoTexto.textContent = `ALERTA CRÍTICO · ${formatarCronometro(dados.tempoRestanteParaBloqueio)} para o limite`;
  } else if (supervisao.includes("tempo elevado") || supervisao.includes("pre bloqueio")) {
    bombaPocoTexto.textContent = `Funcionamento prolongado · ${formatarCronometro(dados.tempoRestanteParaBloqueio)}`;
  } else {
    bombaPocoTexto.textContent = bombaAtiva ? "Bomba ligada" : "Bomba desligada";
  }
  estadoBombas.poco.textoStatus = bombaPocoTexto.textContent;
}

function marcarBombasSemComunicacao() {
  Object.values(estadoBombas).forEach((bomba) => {
    bomba.ativo = false;
    bomba.semComunicacao = true;
    bomba.segundosBase = 0;
    bomba.textoStatus = "";
    renderizarBomba(bomba);
  });
}

function traduzirStatus(status) {
  if (status === "NORMAL") return "Operação";
  if (status === "ATENCAO") return "Atenção";
  if (status === "OFFLINE") return "Offline";
  return status || "Online";
}

function processarDadosSuperior(dados) {
    const nivel = limitarNivel(dados.nivel);
    if (nivel === null) return;
    atualizarNivelReservatorio("superior", nivel, {
      volume: dados.volume,
      descricao: descricaoSuperior(dados, nivel)
    });
    configuracaoReservatorios.superior.status.textContent = dados.falhaSensor
      ? "Sensor em falha"
      : "Online";
    configuracaoReservatorios.superior.status.className = dados.falhaSensor
      ? "status-atencao"
      : "status-online";
    statusTexto.textContent = traduzirStatus(dados.status);
    atualizarBombasSuperior(dados);
}

function processarDadosInferior(dados) {
    const nivel = limitarNivel(dados.nivel);
    if (nivel === null) {
      marcarReservatorioOffline("inferior", true);
      return;
    }
    atualizarNivelReservatorio("inferior", nivel, {
      volume: dados.volume,
      descricao: descricaoSuperior(dados, nivel)
    });
    estadoReservatorios.inferior.atualizadoPor = dados.atualizadoPor;
    configuracaoReservatorios.inferior.operador.textContent = dados.atualizadoPor
      ? `Atualizado por ${dados.atualizadoPor}`
      : "Sensor automático · ESP32 inferior";
    atualizarBombaPocoInferior(dados);
    atualizarTempoDesdeLeitura();
}

function processarConferenciaOperacional(dados) {
  const status = document.getElementById("statusConferenciaDashboard");
  const operador = document.getElementById("operadorConferenciaDashboard");
  const hora = document.getElementById("horaConferenciaDashboard");
  const observacao = document.getElementById("observacaoConferenciaDashboard");
    if (dados.conferenciaHoje && dados.ultimaConferencia) {
      const data = new Date(dados.ultimaConferencia.dataHora);
      status.textContent = "Conferida hoje";
      status.className = "conferencia-ok";
      operador.textContent = dados.ultimaConferencia.operador;
      hora.textContent = Number.isNaN(data.getTime())
        ? ""
        : data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      observacao.textContent = dados.ultimaConferencia.observacao ? `Observação: ${dados.ultimaConferencia.observacao}` : "";
    } else {
      status.textContent = "Pendente";
      status.className = "conferencia-pendente";
      operador.textContent = "Nenhuma conferência registrada hoje.";
      hora.textContent = "";
      observacao.textContent = "";
    }
}

function formatarPublicacaoAviso(valor) {
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "horário indisponível";
  const hoje = new Date();
  const mesmaData = data.toLocaleDateString("pt-BR") === hoje.toLocaleDateString("pt-BR");
  const hora = data.toLocaleTimeString("pt-BR", {hour:"2-digit", minute:"2-digit"});
  return mesmaData ? `às ${hora}` : `em ${data.toLocaleDateString("pt-BR")} às ${hora}`;
}

function renderizarAvisosOperacionais(avisos) {
  const area = document.getElementById("avisosOperacionais");
  const lista = document.getElementById("listaAvisosOperacionais");
  lista.replaceChildren();
  avisos.forEach((aviso) => {
    const item = document.createElement("article");
    const mensagem = document.createElement("strong");
    const autoria = document.createElement("small");
    mensagem.textContent = aviso.mensagem;
    autoria.textContent = `Publicado por ${aviso.criadoPor} ${formatarPublicacaoAviso(aviso.criadoEm)}`;
    item.append(mensagem, autoria);
    lista.append(item);
  });
  area.hidden = avisos.length === 0;
  area.classList.toggle("visivel", avisos.length > 0);
}

function processarAvisosOperacionais(dados) {
  renderizarAvisosOperacionais(Array.isArray(dados.avisos) ? dados.avisos : []);
}

marcarReservatorioOffline("superior", true);
marcarReservatorioOffline("inferior", true);
Object.values(estadoBombas).forEach(renderizarBomba);
window.addEventListener("hydromonitor:dados", ({ detail }) => {
  if (detail.fonte === "superior") processarDadosSuperior(detail.dados);
  if (detail.fonte === "inferior") processarDadosInferior(detail.dados);
  if (detail.fonte === "conferencia") processarConferenciaOperacional(detail.dados);
  if (detail.fonte === "avisos") processarAvisosOperacionais(detail.dados);
});

window.addEventListener("hydromonitor:comunicacao", ({ detail }) => {
  if (detail.online) return;
  if (detail.fonte === "superior") {
    marcarReservatorioOffline("superior");
    statusTexto.textContent = "Offline";
    estadoBombas.recalque.semComunicacao = true;
    renderizarBomba(estadoBombas.recalque);
  }
  if (detail.fonte === "inferior") {
    marcarReservatorioOffline("inferior");
    estadoBombas.poco.semComunicacao = true;
    estadoBombas.poco.textoStatus = "";
    renderizarBomba(estadoBombas.poco);
  }
});

window.addEventListener("hydromonitor:segundo", () => {
  Object.values(estadoBombas).forEach(renderizarBomba);
  atualizarTempoDesdeLeitura();
});
