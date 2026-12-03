#!/usr/bin/env python3
"""Simulador dos dois ESP32 do HydroMonitor (modo demonstração, sem hardware).

Sobe dois servidores HTTP que respondem como os ESP32 reais:
  - ESP32 Superior  -> http://127.0.0.1:9101/dados  (nível superior + bomba de recalque)
  - ESP32 Inferior  -> http://127.0.0.1:9102/dados  (nível inferior + bomba do poço artesiano)

A física é simplificada: a bomba de recalque transfere água do inferior para o superior,
a bomba do poço enche o inferior e o consumo esvazia o superior. As bombas ligam e
desligam sozinhas por faixa de nível, como as boias do sistema real.

Uso:
  python3 demo/simulador_esp32.py            # velocidade padrão
  python3 demo/simulador_esp32.py --rapido   # acelera para demonstração/GIF

Depois aponte js/config.js para os endereços acima (veja o README).
"""
from __future__ import annotations

import argparse
import json
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CAPACIDADE = 30000
LOCK = threading.Lock()

estado = {
    "superior": {"nivel": 38.0, "bomba": False, "inicio": None, "ultimo": 0},
    "inferior": {
        "nivel": 72.0, "bomba": False, "inicio": None, "ultimo": 0,
        "liberado": True, "bloqueioManual": False, "operador": None, "partidas": 0,
    },
    "consumo": 0.35,  # % por passo no reservatório superior
}


def segundos(inicio: float | None) -> int:
    return int(time.time() - inicio) if inicio else 0


def dados_superior() -> dict:
    s = estado["superior"]
    nivel = round(s["nivel"], 1)
    return {
        "nivel": nivel,
        "volume": round(nivel * CAPACIDADE / 100),
        "status": "NORMAL" if nivel >= 40 else "ATENCAO",
        "falhaSensor": False,
        "calibracaoValida": True,
        "leituraSensorValida": True,
        "bombaRecalque": s["bomba"],
        "tempoBombaRecalqueSegundos": segundos(s["inicio"]) if s["bomba"] else s["ultimo"],
    }


def dados_inferior() -> dict:
    i = estado["inferior"]
    nivel = round(i["nivel"], 1)
    tempo = segundos(i["inicio"])
    return {
        "nivel": nivel,
        "volume": round(nivel * CAPACIDADE / 100),
        "leituraSensorValida": True,
        "falhaSensor": False,
        "bombaPocoArtesiano": i["bomba"],
        "tempoBombaPocoArtesianoSegundos": tempo if i["bomba"] else i["ultimo"],
        "tempoUltimoCicloSegundos": i["ultimo"],
        "comandoBombaLiberado": i["liberado"],
        "bloqueioManual": i["bloqueioManual"],
        "bloqueioAutomatico": False,
        "operadorUltimoComando": i["operador"],
        "estadoSupervisaoBomba": "NORMAL",
        "numeroPartidasPeriodo": i["partidas"],
        "tempoRestanteParaAlerta": max(0, 3600 - tempo) if i["bomba"] else 3600,
        "tempoRestanteParaBloqueio": max(0, 5400 - tempo) if i["bomba"] else 5400,
        "tempoRestanteDescanso": 0,
        "protecaoAutomaticaHabilitada": True,
        "motivoBloqueio": "Comando manual" if i["bloqueioManual"] else "",
    }


def ligar(chave: str, ligado: bool) -> None:
    r = estado[chave]
    if ligado and not r["bomba"]:
        r["bomba"], r["inicio"] = True, time.time()
        if chave == "inferior":
            r["partidas"] += 1
    elif not ligado and r["bomba"]:
        r["bomba"], r["ultimo"], r["inicio"] = False, segundos(r["inicio"]), None


def simular(passo: float) -> None:
    while True:
        with LOCK:
            s, i = estado["superior"], estado["inferior"]
            # "Boias": faixas de liga/desliga
            if s["nivel"] < 40 and i["nivel"] > 15:
                ligar("superior", True)
            if s["nivel"] >= 92 or i["nivel"] <= 15:
                ligar("superior", False)
            if i["liberado"] and i["nivel"] < 55:
                ligar("inferior", True)
            if i["nivel"] >= 95 or not i["liberado"]:
                ligar("inferior", False)
            # Física simplificada
            s["nivel"] -= estado["consumo"] * passo
            if s["bomba"]:
                s["nivel"] += 1.6 * passo
                i["nivel"] -= 1.1 * passo
            if i["bomba"]:
                i["nivel"] += 0.9 * passo
            s["nivel"] = max(0.0, min(100.0, s["nivel"]))
            i["nivel"] = max(0.0, min(100.0, i["nivel"]))
        time.sleep(0.5)


def criar_handler(fonte: str):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # silencioso
            pass

        def cors(self):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def responder(self, dados: dict, codigo: int = 200):
            corpo = json.dumps(dados).encode()
            self.send_response(codigo)
            self.cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)

        def do_OPTIONS(self):
            self.send_response(HTTPStatus.NO_CONTENT)
            self.cors()
            self.end_headers()

        def do_GET(self):
            if self.path.startswith("/dados"):
                with LOCK:
                    self.responder(dados_superior() if fonte == "superior" else dados_inferior())
            else:
                self.responder({"dispositivo": f"ESP32 {fonte} (simulado)", "rota": "/dados"})

        def do_POST(self):
            tamanho = int(self.headers.get("Content-Length") or 0)
            corpo = json.loads(self.rfile.read(tamanho) or b"{}")
            with LOCK:
                if fonte == "inferior" and self.path in ("/api/bomba/bloquear", "/api/bomba/liberar"):
                    i = estado["inferior"]
                    bloquear = self.path.endswith("bloquear")
                    i["liberado"], i["bloqueioManual"] = not bloquear, bloquear
                    i["operador"] = corpo.get("operador")
                    if bloquear:
                        ligar("inferior", False)
                    dados = dados_inferior()
                    dados["mensagem"] = "Comando da bomba bloqueado." if bloquear else "Comando da bomba liberado."
                    self.responder(dados)
                elif self.path == "/simular":  # ajuste de cenário (uso em testes/gravações)
                    for chave in ("superior", "inferior"):
                        if chave in corpo and "nivel" in corpo[chave]:
                            estado[chave]["nivel"] = float(corpo[chave]["nivel"])
                    if "consumo" in corpo:
                        estado["consumo"] = float(corpo["consumo"])
                    self.responder({"sucesso": True})
                else:
                    self.responder({"sucesso": False, "mensagem": "Rota não encontrada."}, 404)

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--rapido", action="store_true", help="acelera a simulação")
    args = parser.parse_args()
    threading.Thread(target=simular, args=(3.0 if args.rapido else 0.4,), daemon=True).start()
    for fonte, porta in (("superior", 9101), ("inferior", 9102)):
        servidor = ThreadingHTTPServer(("127.0.0.1", porta), criar_handler(fonte))
        threading.Thread(target=servidor.serve_forever, daemon=True).start()
        print(f"ESP32 {fonte} simulado em http://127.0.0.1:{porta}/dados")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nSimulador encerrado.")


if __name__ == "__main__":
    main()
