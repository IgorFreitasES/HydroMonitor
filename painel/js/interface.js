const dataTexto = document.getElementById("dataTexto");
const horaTexto = document.getElementById("horaTexto");
function atualizarDataHoraInterface() {
  const agora = new Date();
  const dataFormatada = agora.toLocaleDateString("pt-BR", {weekday:"short", day:"2-digit", month:"2-digit", year:"numeric"}).replace(".", "");
  dataTexto.textContent = dataFormatada.charAt(0).toLocaleUpperCase("pt-BR") + dataFormatada.slice(1);
  horaTexto.textContent = agora.toLocaleTimeString("pt-BR", {hour:"2-digit", minute:"2-digit", hour12:false});
}
atualizarDataHoraInterface();
window.addEventListener("hydromonitor:segundo", atualizarDataHoraInterface);
