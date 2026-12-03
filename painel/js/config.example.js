// Configuração da interface do HydroMonitor.
// COPIE este arquivo para "config.js" e ajuste para a sua instalação:
//   cp js/config.example.js js/config.js
// O config.js fica fora do Git (.gitignore), então IPs e nomes reais não vão para o repositório.
window.HYDROMONITOR_CONFIG = Object.freeze({
  modo: "local",
  // Vazio = mesma origem da página (Nginx/servidor local).
  servidorBaseUrl: "",
  // Endereços dos ESP32 na rede local.
  espSuperiorBaseUrl: "http://192.168.0.95",
  espInferiorBaseUrl: "http://192.168.0.98",
  // ÚNICO LOCAL PARA ALTERAR OS OPERADORES AUTORIZADOS (lido também pelo server.py).
  operadoresAutorizados: ["Operador 1", "Operador 2"],
  exibirCentralStatus: false,
  emitirAlertasInterface: false
});
