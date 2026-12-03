#!/usr/bin/env python3
"""Servidor local do HydroMonitor, sem dependências externas."""

from __future__ import annotations

import json
import os
import re
import tempfile
import threading
from datetime import datetime
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

HOST = "0.0.0.0"
PORTA = int(os.environ.get("HYDROMONITOR_PORT", "80"))
CAPACIDADE_LITROS = 30000
MAX_OBSERVACAO = 200
TIMEZONE = ZoneInfo("America/Sao_Paulo")
RAIZ = Path(__file__).resolve().parent
DADOS = RAIZ / "dados"
ARQUIVO_RESERVATORIO = DADOS / "reservatorio-inferior.json"
ARQUIVO_CONFERENCIA = DADOS / "conferencia-operacional.json"
ARQUIVOS_CONFIG = (RAIZ / "js" / "config.js", RAIZ / "js" / "config.example.js")
ARQUIVO_AVISOS = DADOS / "avisos-operacionais.json"
MAX_AVISO = 120
LOCK_DADOS = threading.RLock()

# Origens extras (ex.: PWA hospedada no Firebase) vêm de HYDROMONITOR_ALLOWED_ORIGINS.
ORIGENS_PADRAO = {
    "http://localhost",
    "http://127.0.0.1",
}
ORIGENS_PERMITIDAS = ORIGENS_PADRAO | {
    origem.strip().rstrip("/")
    for origem in os.environ.get("HYDROMONITOR_ALLOWED_ORIGINS", "").split(",")
    if origem.strip()
}

ESTADO_INICIAL_RESERVATORIO = {
    "nivel": None,
    "volume": None,
    "capacidade": CAPACIDADE_LITROS,
    "modo": "manual",
    "observacao": "",
    "atualizadoEm": None,
    "atualizadoPor": None,
}
ESTADO_INICIAL_CONFERENCIA = {"ultimaConferencia": None}
ESTADO_INICIAL_AVISOS = {"avisos": []}


def carregar_operadores_autorizados() -> tuple[str, ...]:
    """Lê a única lista de operadores, mantida em js/config.js (ou no exemplo)."""
    arquivo = next((caminho for caminho in ARQUIVOS_CONFIG if caminho.exists()), None)
    if arquivo is None:
        raise RuntimeError("js/config.js não encontrado. Copie js/config.example.js para js/config.js.")
    texto = arquivo.read_text(encoding="utf-8")
    correspondencia = re.search(r"operadoresAutorizados\s*:\s*(\[[\s\S]*?\])", texto)
    if not correspondencia:
        raise RuntimeError(f"Campo operadoresAutorizados não encontrado em {arquivo.name}.")
    nomes = json.loads(correspondencia.group(1))
    if not isinstance(nomes, list) or not nomes or not all(
        isinstance(nome, str) and nome.strip() for nome in nomes
    ):
        raise RuntimeError("OPERADORES_AUTORIZADOS possui formato inválido.")
    return tuple(nome.strip() for nome in nomes)


OPERADORES_AUTORIZADOS = carregar_operadores_autorizados()


def agora_iso() -> str:
    return datetime.now(TIMEZONE).isoformat(timespec="seconds")


def ler_json(caminho: Path, padrao: dict) -> dict:
    with LOCK_DADOS:
        try:
            dados = json.loads(caminho.read_text(encoding="utf-8"))
            return dados if isinstance(dados, dict) else dict(padrao)
        except (FileNotFoundError, json.JSONDecodeError, OSError):
            return dict(padrao)


def gravar_json_atomico(caminho: Path, dados: dict) -> None:
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_DADOS:
        descritor, temporario = tempfile.mkstemp(
            prefix=f".{caminho.stem}-", suffix=".tmp", dir=caminho.parent
        )
        try:
            with os.fdopen(descritor, "w", encoding="utf-8", newline="\n") as arquivo:
                json.dump(dados, arquivo, ensure_ascii=False, indent=2)
                arquivo.write("\n")
                arquivo.flush()
                os.fsync(arquivo.fileno())
            os.replace(temporario, caminho)
        except Exception:
            try:
                os.unlink(temporario)
            except OSError:
                pass
            raise


def garantir_arquivos() -> None:
    DADOS.mkdir(parents=True, exist_ok=True)
    if not ARQUIVO_RESERVATORIO.exists():
        gravar_json_atomico(ARQUIVO_RESERVATORIO, ESTADO_INICIAL_RESERVATORIO)
    if not ARQUIVO_CONFERENCIA.exists():
        gravar_json_atomico(ARQUIVO_CONFERENCIA, ESTADO_INICIAL_CONFERENCIA)
    if not ARQUIVO_AVISOS.exists():
        gravar_json_atomico(ARQUIVO_AVISOS, ESTADO_INICIAL_AVISOS)


def data_local_iso(data_hora: str | None) -> str | None:
    if not data_hora:
        return None
    try:
        return datetime.fromisoformat(data_hora).astimezone(TIMEZONE).date().isoformat()
    except (TypeError, ValueError):
        return None


def conferencia_hoje(dados: dict) -> bool:
    registro = dados.get("ultimaConferencia")
    return bool(
        isinstance(registro, dict)
        and data_local_iso(registro.get("dataHora"))
        == datetime.now(TIMEZONE).date().isoformat()
    )


class HydroMonitorHandler(SimpleHTTPRequestHandler):
    server_version = "HydroMonitor/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(RAIZ), **kwargs)

    def log_message(self, formato: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {self.address_string()} - {formato % args}")

    def origem_cors_permitida(self) -> str | None:
        origem = self.headers.get("Origin", "").rstrip("/")
        return origem if origem in ORIGENS_PERMITIDAS else None

    def adicionar_cabecalhos_cors(self) -> None:
        origem = self.origem_cors_permitida()
        if origem:
            self.send_header("Access-Control-Allow-Origin", origem)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            if self.headers.get("Access-Control-Request-Private-Network") == "true":
                self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self) -> None:
        if not self.origem_cors_permitida():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        self.adicionar_cabecalhos_cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def enviar_json(self, codigo: int, dados: dict) -> None:
        corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.adicionar_cabecalhos_cors()
        self.end_headers()
        self.wfile.write(corpo)

    def ler_corpo_json(self) -> dict:
        tamanho = int(self.headers.get("Content-Length", "0"))
        if tamanho <= 0 or tamanho > 8192:
            raise ValueError("Corpo JSON ausente ou muito grande.")
        try:
            dados = json.loads(self.rfile.read(tamanho).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as erro:
            raise ValueError("Corpo JSON inválido.") from erro
        if not isinstance(dados, dict):
            raise ValueError("O corpo da requisição deve ser um objeto JSON.")
        return dados

    def validar_operador(self, valor: object) -> str:
        if not isinstance(valor, str) or valor not in OPERADORES_AUTORIZADOS:
            raise ValueError("Operador não autorizado.")
        return valor

    def validar_observacao(self, valor: object) -> str:
        if valor is None:
            return ""
        if not isinstance(valor, str):
            raise ValueError("A observação deve ser um texto.")
        observacao = valor.strip()
        if len(observacao) > MAX_OBSERVACAO:
            raise ValueError(f"A observação deve ter no máximo {MAX_OBSERVACAO} caracteres.")
        return observacao

    def validar_mensagem_aviso(self, valor: object) -> str:
        if not isinstance(valor, str):
            raise ValueError("A mensagem do aviso deve ser um texto.")
        mensagem = valor.strip()
        if not mensagem:
            raise ValueError("Informe a mensagem do aviso.")
        if len(mensagem) > MAX_AVISO:
            raise ValueError(f"A mensagem deve ter no máximo {MAX_AVISO} caracteres.")
        return mensagem

    def do_GET(self) -> None:
        rota = urlparse(self.path).path
        if rota == "/api/health":
            self.enviar_json(HTTPStatus.OK, {"sucesso": True, "servico": "HydroMonitor", "dataHora": agora_iso()})
            return
        if rota == "/api/reservatorio-inferior":
            dados = ler_json(ARQUIVO_RESERVATORIO, ESTADO_INICIAL_RESERVATORIO)
            self.enviar_json(HTTPStatus.OK, {"sucesso": True, **dados})
            return
        if rota == "/api/conferencia-operacional":
            dados = ler_json(ARQUIVO_CONFERENCIA, ESTADO_INICIAL_CONFERENCIA)
            self.enviar_json(
                HTTPStatus.OK,
                {"sucesso": True, **dados, "conferenciaHoje": conferencia_hoje(dados)},
            )
            return
        if rota == "/api/avisos-operacionais":
            dados = ler_json(ARQUIVO_AVISOS, ESTADO_INICIAL_AVISOS)
            avisos = dados.get("avisos", [])
            ativos = [aviso for aviso in avisos if isinstance(aviso, dict) and aviso.get("ativo") is True]
            self.enviar_json(HTTPStatus.OK, {"sucesso": True, "avisos": ativos})
            return
        if rota.startswith("/dados/") or rota == "/dados":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        super().do_GET()

    def do_POST(self) -> None:
        rota = urlparse(self.path).path
        if rota not in {
            "/api/reservatorio-inferior",
            "/api/conferencia-operacional",
            "/api/avisos-operacionais",
            "/api/avisos-operacionais/encerrar",
        }:
            self.enviar_json(
                HTTPStatus.NOT_FOUND,
                {"sucesso": False, "mensagem": "Endpoint não encontrado."},
            )
            return
        try:
            entrada = self.ler_corpo_json()
            if rota == "/api/reservatorio-inferior":
                self.enviar_json(HTTPStatus.METHOD_NOT_ALLOWED, {"sucesso": False, "mensagem": "O nível inferior é fornecido pelo sensor e não aceita atualização manual."})
            elif rota == "/api/conferencia-operacional":
                self.salvar_conferencia(entrada)
            elif rota == "/api/avisos-operacionais":
                self.criar_aviso(entrada)
            elif rota == "/api/avisos-operacionais/encerrar":
                self.encerrar_aviso(entrada)
        except ValueError as erro:
            self.enviar_json(
                HTTPStatus.BAD_REQUEST,
                {"sucesso": False, "mensagem": str(erro)},
            )
        except OSError:
            self.enviar_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"sucesso": False, "mensagem": "Falha ao gravar os dados."},
            )

    def salvar_conferencia(self, entrada: dict) -> None:
        """Registra a conferência sem alterar qualquer nível de reservatório."""
        permitidos = {"operador", "observacao"}
        extras = set(entrada) - permitidos
        if extras:
            raise ValueError(f"Campos não permitidos: {', '.join(sorted(extras))}.")
        operador = self.validar_operador(entrada.get("operador"))
        observacao = self.validar_observacao(entrada.get("observacao"))
        instante = agora_iso()
        conferencia = {"ultimaConferencia": {"operador": operador, "dataHora": instante, "observacao": observacao}}
        gravar_json_atomico(ARQUIVO_CONFERENCIA, conferencia)
        self.enviar_json(
            HTTPStatus.CREATED,
            {"sucesso": True, "mensagem": "Conferência Operacional registrada com sucesso.", "conferenciaHoje": True, **conferencia},
        )

    def criar_aviso(self, entrada: dict) -> None:
        extras = set(entrada) - {"operador", "mensagem"}
        if extras:
            raise ValueError(f"Campos não permitidos: {', '.join(sorted(extras))}.")
        operador = self.validar_operador(entrada.get("operador"))
        mensagem = self.validar_mensagem_aviso(entrada.get("mensagem"))
        with LOCK_DADOS:
            dados = ler_json(ARQUIVO_AVISOS, ESTADO_INICIAL_AVISOS)
            avisos = dados.get("avisos", [])
            if not isinstance(avisos, list):
                avisos = []
            if any(a.get("ativo") is True and a.get("mensagem") == mensagem and a.get("criadoPor") == operador for a in avisos if isinstance(a, dict)):
                raise ValueError("Este aviso já está ativo para o operador selecionado.")
            instante = agora_iso()
            aviso = {"id": f"aviso-{datetime.now(TIMEZONE).strftime('%Y%m%d%H%M%S%f')}", "mensagem": mensagem, "ativo": True, "criadoPor": operador, "criadoEm": instante, "encerradoPor": None, "encerradoEm": None}
            avisos.append(aviso)
            ativos = [a for a in avisos if isinstance(a, dict) and a.get("ativo") is True]
            encerrados = [a for a in avisos if isinstance(a, dict) and a.get("ativo") is not True][-100:]
            gravar_json_atomico(ARQUIVO_AVISOS, {"avisos": ativos + encerrados})
        self.enviar_json(HTTPStatus.CREATED, {"sucesso": True, "mensagem": "Aviso publicado com sucesso.", "aviso": aviso})

    def encerrar_aviso(self, entrada: dict) -> None:
        extras = set(entrada) - {"id", "operador"}
        if extras:
            raise ValueError(f"Campos não permitidos: {', '.join(sorted(extras))}.")
        identificador = entrada.get("id")
        if not isinstance(identificador, str) or not identificador.strip():
            raise ValueError("Identificador do aviso inválido.")
        operador = self.validar_operador(entrada.get("operador"))
        with LOCK_DADOS:
            dados = ler_json(ARQUIVO_AVISOS, ESTADO_INICIAL_AVISOS)
            avisos = dados.get("avisos", [])
            aviso = next((a for a in avisos if isinstance(a, dict) and a.get("id") == identificador and a.get("ativo") is True), None)
            if aviso is None:
                raise ValueError("Aviso ativo não encontrado.")
            aviso["ativo"] = False
            aviso["encerradoPor"] = operador
            aviso["encerradoEm"] = agora_iso()
            gravar_json_atomico(ARQUIVO_AVISOS, {"avisos": avisos})
        self.enviar_json(HTTPStatus.OK, {"sucesso": True, "mensagem": "Aviso marcado como resolvido com sucesso."})


def executar() -> None:
    garantir_arquivos()
    print("Painel de manutenção disponível na rede local, sem token nesta fase.")
    print(f"Operadores autorizados: {', '.join(OPERADORES_AUTORIZADOS)}")
    print(f"HydroMonitor disponível em http://0.0.0.0:{PORTA}/")
    servidor = ThreadingHTTPServer((HOST, PORTA), HydroMonitorHandler)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrando o HydroMonitor...")
    finally:
        servidor.server_close()


if __name__ == "__main__":
    executar()
