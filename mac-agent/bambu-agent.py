#!/usr/bin/env python3
"""Agente de GeekZone: lee TU historial de impresiones de Bambu Lab desde tu computador
(con tu propia sesión) y lo envía a tu app. Solo usa la librería estándar de Python.

Uso:
  python3 bambu-agent.py login CORREO            -> te envía un código por correo
  python3 bambu-agent.py login CORREO CODIGO     -> guarda la sesión en este computador
  python3 bambu-agent.py sync                    -> envía el historial a la app
  python3 bambu-agent.py install                 -> deja la sincronización automática (cada 15 min)
"""
import json, os, sys, urllib.request, urllib.error, pathlib, subprocess, plistlib

HOME = pathlib.Path.home() / ".geekzone"
CFG = HOME / "config.json"      # {"app": "https://...", "key": "..."}
TOK = HOME / "bambu.json"       # sesión de Bambu (solo en este computador)
API = "https://api.bambulab.com"
HEAD = {
    "Content-Type": "application/json",
    "User-Agent": "bambu_network_agent/01.09.05.01",
    "X-BBL-Client-Name": "OrcaSlicer",
    "X-BBL-Client-Type": "slicer",
    "X-BBL-Client-Version": "01.09.05.51",
    "X-BBL-Language": "es-ES",
}

def call(url, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or HEAD, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "ignore")[:300]
        try: return e.code, json.loads(txt)
        except Exception: return e.code, {"raw": txt}

def login(email, code=None):
    HOME.mkdir(exist_ok=True)
    if not code:
        st, d = call(API + "/v1/user-service/user/sendemail/code", {"email": email, "type": "codeLogin"})
        print("Código enviado a", email, "(revisa tu correo)" if st == 200 else f"-> error {st}: {d}")
        return
    st, d = call(API + "/v1/user-service/user/login", {"account": email, "code": code.strip()})
    if not d.get("accessToken"):
        sys.exit(f"No se pudo entrar ({st}): {d}")
    TOK.write_text(json.dumps({"account": email, "accessToken": d["accessToken"], "refreshToken": d.get("refreshToken")}))
    os.chmod(TOK, 0o600)
    print("Sesión de Bambu guardada en este computador.")

def sync():
    cfg = json.loads(CFG.read_text()); tok = json.loads(TOK.read_text())
    st, d = call(API + "/v1/user-service/my/tasks?limit=50", None, {**HEAD, "Authorization": "Bearer " + tok["accessToken"]})
    if st != 200:
        sys.exit(f"Bambu respondió {st}: {str(d)[:200]}")
    tasks = d.get("hits", [])
    st, r = call(cfg["app"].rstrip("/") + "/api/bambu/ingest", {"tasks": tasks}, {"Content-Type": "application/json", "x-agent-key": cfg["key"]})
    print(f"Enviadas {len(tasks)} impresiones -> app {st}: {r}")

def install():
    script = str(pathlib.Path(__file__).resolve())
    plist = {
        "Label": "cl.geekzone.bambu-agent",
        "ProgramArguments": ["/usr/bin/python3", script, "sync"],
        "StartInterval": 900, "RunAtLoad": True,
        "StandardOutPath": str(HOME / "agent.log"), "StandardErrorPath": str(HOME / "agent.log"),
    }
    path = pathlib.Path.home() / "Library/LaunchAgents/cl.geekzone.bambu-agent.plist"
    path.write_bytes(plistlib.dumps(plist))
    subprocess.run(["launchctl", "unload", str(path)], capture_output=True)
    subprocess.run(["launchctl", "load", str(path)], check=False)
    print("Listo: se sincroniza solo cada 15 minutos mientras el computador esté encendido.")

if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["login"] and len(a) >= 2: login(a[1], a[2] if len(a) > 2 else None)
    elif a[:1] == ["sync"]: sync()
    elif a[:1] == ["install"]: install()
    else: print(__doc__)
