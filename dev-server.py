# -*- coding: utf-8 -*-
"""
Servidor local de testes para Windows (Python padrão, sem dependências externas).
Simula localmente as rotas Serverless da Vercel (/api/criar-checkout, /api/status-checkout,
/api/webhook-infinitepay), conectando na InfinitePay real se INFINITEPAY_HANDLE /
INFINITEPAY_API_KEY estiverem no arquivo .env, ou usando Modo Sandbox Local automaticamente!
"""

import datetime
import http.server
import json
import mimetypes
import os
import re
import secrets
import urllib.error
import urllib.parse
import urllib.request

PORT = int(os.environ.get("PORT", "3081"))
SALES_ROOT = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = os.path.abspath(os.path.join(SALES_ROOT, "..", "app-diccao"))
INFINITEPAY_API_BASE = "https://api.checkout.infinitepay.io"

SANDBOX_STORE = {}


def load_dotenv():
    env_path = os.path.join(SALES_ROOT, ".env")
    if not os.path.exists(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            k = k.strip()
            v = v.strip().strip("'").strip('"')
            if k and k not in os.environ:
                os.environ[k] = v


load_dotenv()


def get_cfg():
    handle = os.environ.get("INFINITEPAY_HANDLE", "francisco-gustavo-1z2").strip().lstrip("$")
    api_key = os.environ.get("INFINITEPAY_API_KEY", "").strip()
    amount_cents = max(
        100,
        int(os.environ.get("PIX_AMOUNT_CENTS") or os.environ.get("AMOUNT_CENTS") or "2700"),
    )
    access_code = os.environ.get("APP_ACCESS_CODE", "DICCAO21").strip() or "DICCAO21"
    app_url = os.environ.get("APP_URL", "/app-diccao/index.html").strip() or "/app-diccao/index.html"
    webhook_secret = os.environ.get("WEBHOOK_SECRET", "").strip()
    is_local_sandbox = (handle == "") and (api_key == "")
    return {
        "handle": handle,
        "apiKey": api_key,
        "amountCents": amount_cents,
        "accessCode": access_code,
        "appUrl": app_url,
        "webhookSecret": webhook_secret,
        "isLocalSandbox": is_local_sandbox,
    }


def only_digits(v):
    return re.sub(r"\D+", "", str(v or ""))


def is_valid_cpf(val):
    cpf = only_digits(val)
    if len(cpf) != 11 or cpf == cpf[0] * 11:
        return False
    s = sum(int(cpf[i]) * (10 - i) for i in range(9))
    r = 11 - (s % 11)
    if r >= 10:
        r = 0
    if r != int(cpf[9]):
        return False
    s = sum(int(cpf[i]) * (11 - i) for i in range(10))
    r = 11 - (s % 11)
    if r >= 10:
        r = 0
    return r == int(cpf[10])


def format_phone_e164(val):
    d = only_digits(val)
    if not d:
        return ""
    if d.startswith("55") and len(d) >= 12:
        return f"+{d}"
    return f"+55{d}"


def infinitepay_request(path, method, api_key, payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "VozDiccaoPro/1.0",
    }
    if api_key:
        headers["X-Api-Key"] = api_key

    req = urllib.request.Request(
        f"{INFINITEPAY_API_BASE}{path}",
        data=data,
        method=method,
        headers=headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, True, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"error": raw}
        return e.code, False, parsed


class DevHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[DEV-INFINITEPAY] {self.address_string()} - {fmt % args}")

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        return json.loads(raw or "{}")

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/criar-checkout":
            return self.handle_criar_checkout()
        if parsed.path == "/api/webhook-infinitepay":
            return self.send_json(200, {"ok": True, "local": True})
        self.send_json(404, {"ok": False, "error": "Rota POST não encontrada."})

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/status-checkout":
            return self.handle_status_checkout(parsed)
        return self.serve_static(urllib.parse.unquote(parsed.path))

    def handle_criar_checkout(self):
        try:
            body = self.read_json_body()
            name = re.sub(r"\s+", " ", str(body.get("name") or "").strip())
            email = str(body.get("email") or "").strip().lower()
            phone = only_digits(body.get("cellphone"))
            cpf = only_digits(body.get("taxId"))
            method = str(body.get("method") or "pix").strip().lower()

            if len(name) < 3 or " " not in name:
                return self.send_json(400, {"ok": False, "error": "Informe seu nome e sobrenome."})
            if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", email):
                return self.send_json(400, {"ok": False, "error": "Informe um e-mail válido."})
            if len(phone) < 10 or len(phone) > 13:
                return self.send_json(400, {"ok": False, "error": "Informe um WhatsApp válido com DDD."})
            if cpf and not is_valid_cpf(cpf):
                return self.send_json(400, {"ok": False, "error": "CPF inválido. Confira os 11 dígitos."})

            cfg = get_cfg()
            host = self.headers.get("Host") or f"localhost:{PORT}"
            origin = f"http://{host}"
            order_nsu = f"diccao_{int(datetime.datetime.now().timestamp() * 1000)}_{secrets.token_hex(3)}"

            redirect_qs = urllib.parse.urlencode(
                {
                    "metodo": "infinitepay",
                    "order_nsu": order_nsu,
                    "name": name,
                    "email": email,
                    "phone": phone,
                }
            )
            redirect_url = f"{origin}/acesso.html?{redirect_qs}"

            if cfg["isLocalSandbox"]:
                rec = {
                    "orderNsu": order_nsu,
                    "amount": cfg["amountCents"],
                    "status": "PENDING",
                    "url": f"./acesso.html?{redirect_qs}&sandbox=1",
                    "method": method,
                }
                SANDBOX_STORE[order_nsu] = rec
                return self.send_json(200, {"ok": True, "isLocalSandbox": True, "checkout": rec})

            payload = {
                "handle": cfg["handle"],
                "order_nsu": order_nsu,
                "redirect_url": redirect_url,
                "items": [
                    {
                        "quantity": 1,
                        "price": cfg["amountCents"],
                        "description": "Voz & Dicção Pro — Acesso Vitalício",
                    }
                ],
                "customer": {
                    "name": name,
                    "email": email,
                    "phone_number": format_phone_e164(phone),
                },
            }

            if cfg["apiKey"]:
                methods_enabled = (
                    ["credit_card"]
                    if method == "card"
                    else ["pix"]
                    if method == "pix"
                    else ["pix", "credit_card"]
                )
                payload["options"] = {
                    "require_delivery_address": False,
                    "single_payment": True,
                    "payment_methods_enabled": methods_enabled,
                }

            st, ok, js = infinitepay_request("/links", "POST", cfg["apiKey"], payload)
            if (not ok) and ("options" in payload):
                fallback = dict(payload)
                fallback.pop("options", None)
                st, ok, js = infinitepay_request("/links", "POST", cfg["apiKey"], fallback)

            url = js.get("url") or js.get("checkout_url") or js.get("link") or (js.get("data") or {}).get("url") or ""
            if ok and url:
                return self.send_json(
                    200,
                    {
                        "ok": True,
                        "isLocalSandbox": False,
                        "checkout": {
                            "orderNsu": order_nsu,
                            "amount": cfg["amountCents"],
                            "status": "PENDING",
                            "url": url,
                            "method": method,
                        },
                    },
                )

            err_msg = js.get("error") or js.get("message") or f"Erro InfinitePay (HTTP {st})"
            return self.send_json(400, {"ok": False, "error": str(err_msg)})
        except Exception as e:
            return self.send_json(500, {"ok": False, "error": str(e)})

    def handle_status_checkout(self, parsed):
        qs = urllib.parse.parse_qs(parsed.query)
        order_nsu = (qs.get("order_nsu") or [""])[0].strip()
        tx_nsu = (qs.get("transaction_nsu") or [""])[0].strip()
        slug = (qs.get("slug") or qs.get("invoice_slug") or [""])[0].strip()
        sandbox_ok = (qs.get("sandbox") or [""])[0] == "1"
        cfg = get_cfg()

        if sandbox_ok or (order_nsu and order_nsu in SANDBOX_STORE):
            item = SANDBOX_STORE.get(order_nsu)
            if item and sandbox_ok:
                item["status"] = "PAID"
            paid = sandbox_ok or (item and item["status"] == "PAID")
            out = {"ok": True, "paid": paid, "status": "PAID" if paid else "PENDING", "orderNsu": order_nsu}
            if paid:
                out["release"] = {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
            return self.send_json(200, out)

        st, ok, js = infinitepay_request(
            "/payment_check",
            "POST",
            cfg["apiKey"],
            {
                "handle": cfg["handle"],
                "order_nsu": order_nsu,
                "transaction_nsu": tx_nsu,
                "slug": slug,
            },
        )
        if ok:
            d = js.get("data") if isinstance(js.get("data"), dict) else js
            paid = bool(d.get("paid") is True or str(d.get("status") or "").upper() in ("PAID", "APPROVED"))
            out = {
                "ok": True,
                "paid": paid,
                "status": "PAID" if paid else "PENDING",
                "orderNsu": order_nsu,
                "captureMethod": str(d.get("capture_method") or ""),
            }
            if paid:
                out["release"] = {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
            return self.send_json(200, out)

        return self.send_json(502, {"ok": False, "error": str(js.get("error") or js.get("message") or f"HTTP {st}")})

    def serve_static(self, pathname):
        if pathname == "/app-diccao" or pathname.startswith("/app-diccao/"):
            rel = "index.html" if pathname in ("/app-diccao", "/app-diccao/") else pathname[len("/app-diccao/") :]
            base = APP_ROOT
        else:
            rel = "index.html" if pathname == "/" else pathname.lstrip("/")
            base = SALES_ROOT

        target = os.path.abspath(os.path.join(base, rel))
        if not target.startswith(base) or not os.path.isfile(target):
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"Not Found")
            return

        ctype, _ = mimetypes.guess_type(target)
        if target.endswith(".html"):
            ctype = "text/html; charset=utf-8"
        elif target.endswith(".js"):
            ctype = "application/javascript; charset=utf-8"
        elif target.endswith(".css"):
            ctype = "text/css; charset=utf-8"

        with open(target, "rb") as f:
            content = f.read()

        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), DevHandler)
    print(f"Servidor local InfinitePay rodando em http://localhost:{PORT}")
    server.serve_forever()
