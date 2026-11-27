# -*- coding: utf-8 -*-
"""
Servidor local de testes para Windows (Python padrão, sem dependências externas).
Simula localmente as rotas Serverless da Vercel (/api/criar-pix, /api/status-pix, /api/simular-pix),
conectando na AbacatePay real se ABACATEPAY_API_KEY estiver no arquivo .env, ou usando o
Modo Sandbox Local automaticamente em localhost para testar todo o fluxo!
"""

import base64
import datetime
import hashlib
import http.server
import json
import mimetypes
import os
import re
import secrets
import urllib.error
import urllib.parse
import urllib.request
import uuid

PORT = int(os.environ.get("PORT", "3080"))
SALES_ROOT = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = os.path.abspath(os.path.join(SALES_ROOT, "..", "app-diccao"))
ABACATE_BASE = "https://api.abacatepay.com"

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
    raw_key = os.environ.get("ABACATEPAY_API_KEY", "").strip()
    is_placeholder = (not raw_key) or ("coloque_sua_chave_aqui" in raw_key)
    api_key = "" if is_placeholder else raw_key
    amount_cents = max(100, int(os.environ.get("PIX_AMOUNT_CENTS", "2700") or "2700"))
    expires_in = max(120, int(os.environ.get("PIX_EXPIRES_IN", "600") or "600"))
    access_code = os.environ.get("APP_ACCESS_CODE", "DICCAO21").strip() or "DICCAO21"
    app_url = os.environ.get("APP_URL", "/app-diccao/index.html").strip() or "/app-diccao/index.html"
    is_local_sandbox = api_key == ""
    dev_mode = is_local_sandbox or api_key.startswith("abc_dev_")
    return {
        "apiKey": api_key,
        "amountCents": amount_cents,
        "expiresIn": expires_in,
        "accessCode": access_code,
        "appUrl": app_url,
        "isLocalSandbox": is_local_sandbox,
        "devMode": dev_mode,
    }


def only_digits(v):
    return re.sub(r"\D+", "", str(v or ""))


def is_valid_cpf(val):
    cpf = only_digits(val)
    if len(cpf) != 11 or cpf == cpf[0] * 11:
        return False
    s = sum(int(cpf[i]) * (10 - i) for i in range(9))
    r = (11 - (s % 11))
    if r >= 10:
        r = 0
    if r != int(cpf[9]):
        return False
    s = sum(int(cpf[i]) * (11 - i) for i in range(10))
    r = (11 - (s % 11))
    if r >= 10:
        r = 0
    return r == int(cpf[10])


def format_cpf(val):
    d = only_digits(val)[:11]
    return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:11]}" if len(d) == 11 else d


def format_phone(val):
    d = only_digits(val)
    if len(d) > 11 and d.startswith("55"):
        d = d[2:]
    if len(d) == 11:
        return f"({d[:2]}) {d[2:7]}-{d[7:11]}"
    if len(d) == 10:
        return f"({d[:2]}) {d[2:6]}-{d[6:10]}"
    return d


def build_sandbox_qr_base64(seed):
    size = 25
    digest = hashlib.sha256(seed.encode("utf-8")).digest()

    def is_finder(r, c):
        return (r < 7 and c < 7) or (r < 7 and c >= size - 7) or (r >= size - 7 and c < 7)

    def finder_bit(r, c, top, left):
        lr, lc = r - top, c - left
        return lr in (0, 6) or lc in (0, 6) or (2 <= lr <= 4 and 2 <= lc <= 4)

    rects = []
    for r in range(size):
        for c in range(size):
            if is_finder(r, c):
                top = 0 if r < 7 else size - 7
                left = 0 if c < 7 else size - 7
                dark = finder_bit(r, c, top, left)
            else:
                idx = (r * size + c) % len(digest)
                dark = ((digest[idx] >> ((r + c) % 8)) & 1) == 1
            if dark:
                rects.append(f'<rect x="{(c + 2) * 8}" y="{(r + 2) * 8}" width="8" height="8" rx="1.2" fill="#020617"/>')

    total = (size + 4) * 8
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" width="280" height="280">'
        f'<rect width="{total}" height="{total}" fill="#ffffff"/>{"".join(rects)}</svg>'
    )
    b64 = base64.b64encode(svg.encode("utf-8")).decode("ascii")
    return f"data:image/svg+xml;base64,{b64}"


def abacate_request(path, method, api_key, payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"{ABACATE_BASE}{path}",
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "VozDiccaoCheckout/1.0",
        },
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


def normalize_charge(data, cfg, ver):
    now = datetime.datetime.now(datetime.timezone.utc)
    fallback_exp = (now + datetime.timedelta(seconds=cfg["expiresIn"])).isoformat().replace("+00:00", "Z")
    qr = data.get("brCodeBase64") or data.get("qrCodeBase64") or ""
    if qr and not qr.startswith("data:image"):
        qr = f"data:image/png;base64,{qr}"
    raw_st = str(data.get("status") or "PENDING").upper()
    status = "PAID" if raw_st in ("PAID", "COMPLETED", "APPROVED") else raw_st
    return {
        "id": data.get("id"),
        "amount": data.get("amount") or cfg["amountCents"],
        "status": status,
        "brCode": data.get("brCode") or data.get("pixCode") or "",
        "brCodeBase64": qr,
        "expiresAt": data.get("expiresAt") or fallback_exp,
        "apiVersion": ver,
    }


class DevHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[DEV] {self.address_string()} - {fmt % args}")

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
        if parsed.path == "/api/criar-pix":
            return self.handle_criar_pix()
        if parsed.path == "/api/criar-cartao":
            return self.handle_criar_cartao()
        if parsed.path == "/api/simular-pix":
            return self.handle_simular_pix(parsed)
        self.send_json(404, {"ok": False, "error": "Rota POST não encontrada."})

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/status-pix":
            return self.handle_status_pix(parsed)
        if parsed.path == "/api/status-cartao":
            return self.handle_status_cartao(parsed)
        return self.serve_static(urllib.parse.unquote(parsed.path))

    def handle_criar_pix(self):
        try:
            body = self.read_json_body()
            name = str(body.get("name") or "").strip()
            email = str(body.get("email") or "").strip().lower()
            phone = only_digits(body.get("cellphone"))
            cpf = only_digits(body.get("taxId"))

            if len(name) < 3 or " " not in name:
                return self.send_json(400, {"ok": False, "error": "Informe seu nome e sobrenome."})
            if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", email):
                return self.send_json(400, {"ok": False, "error": "Informe um e-mail válido."})
            if len(phone) < 10 or len(phone) > 13:
                return self.send_json(400, {"ok": False, "error": "Informe um WhatsApp válido com DDD."})
            if not is_valid_cpf(cpf):
                return self.send_json(400, {"ok": False, "error": "CPF inválido. Confira os 11 dígitos."})

            cfg = get_cfg()
            if cfg["isLocalSandbox"]:
                cid = "sandbox_pix_" + secrets.token_hex(6)
                now = datetime.datetime.now(datetime.timezone.utc)
                exp = (now + datetime.timedelta(seconds=cfg["expiresIn"])).isoformat().replace("+00:00", "Z")
                brcode = (
                    f"00020126580014br.gov.bcb.pix0136{uuid.uuid4()}5204000053039865405"
                    f"{cfg['amountCents']/100:.2f}5802BR5916VOZ E DICCAO PRO6009SAO PAULO62140510{cid[-10:]}6304ABCD"
                )
                charge = {
                    "id": cid,
                    "amount": cfg["amountCents"],
                    "status": "PENDING",
                    "brCode": brcode,
                    "brCodeBase64": build_sandbox_qr_base64(cid),
                    "expiresAt": exp,
                    "expiresInSeconds": cfg["expiresIn"],
                    "apiVersion": "sandbox",
                }
                SANDBOX_STORE[cid] = dict(charge)
                return self.send_json(
                    200,
                    {"ok": True, "devMode": True, "isLocalSandbox": True, "charge": charge},
                )

            customer = {
                "name": name,
                "email": email,
                "cellphone": format_phone(phone),
                "taxId": format_cpf(cpf),
            }
            ext_id = f"diccao_{int(datetime.datetime.now().timestamp() * 1000)}"

            st, ok, js = abacate_request(
                "/v2/transparents/create",
                "POST",
                cfg["apiKey"],
                {
                    "method": "PIX",
                    "data": {
                        "amount": cfg["amountCents"],
                        "description": "Voz e Diccao Pro - Acesso Vitalicio",
                        "expiresIn": cfg["expiresIn"],
                        "externalId": ext_id,
                        "customer": customer,
                    },
                },
            )
            if ok and js.get("data"):
                ch = normalize_charge(js["data"], cfg, "v2")
                ch["expiresInSeconds"] = cfg["expiresIn"]
                return self.send_json(200, {"ok": True, "devMode": cfg["devMode"], "isLocalSandbox": False, "charge": ch})

            st1, ok1, js1 = abacate_request(
                "/v1/pixQrCode/create",
                "POST",
                cfg["apiKey"],
                {
                    "amount": cfg["amountCents"],
                    "expiresIn": cfg["expiresIn"],
                    "description": "Voz e Diccao Pro - Acesso Vitalicio",
                    "customer": customer,
                    "metadata": {"externalId": ext_id},
                },
            )
            if ok1 and js1.get("data"):
                ch = normalize_charge(js1["data"], cfg, "v1")
                ch["expiresInSeconds"] = cfg["expiresIn"]
                return self.send_json(200, {"ok": True, "devMode": cfg["devMode"], "isLocalSandbox": False, "charge": ch})

            return self.send_json(400, {"ok": False, "error": str(js1.get("error") or js.get("error") or "Erro AbacatePay")})
        except Exception as e:
            return self.send_json(500, {"ok": False, "error": str(e)})

    def handle_status_pix(self, parsed):
        qs = urllib.parse.parse_qs(parsed.query)
        cid = (qs.get("id") or [""])[0].strip()
        ver = (qs.get("v") or [""])[0].strip()
        if not cid:
            return self.send_json(400, {"ok": False, "error": "ID obrigatório."})

        cfg = get_cfg()
        if cid.startswith("sandbox_pix_"):
            item = SANDBOX_STORE.get(cid)
            if not item:
                return self.send_json(404, {"ok": False, "error": "Cobrança não encontrada."})
            exp_dt = datetime.datetime.fromisoformat(item["expiresAt"].replace("Z", "+00:00"))
            if item["status"] == "PENDING" and exp_dt <= datetime.datetime.now(datetime.timezone.utc):
                item["status"] = "EXPIRED"
            res = {"ok": True, "id": cid, "status": item["status"], "expiresAt": item["expiresAt"]}
            if item["status"] == "PAID":
                res["release"] = {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
            return self.send_json(200, res)

        order = ["v1", "v2"] if ver == "v1" else ["v2", "v1"]
        enc = urllib.parse.quote(cid)
        for v in order:
            p = f"/v2/transparents/check?id={enc}" if v == "v2" else f"/v1/pixQrCode/check?id={enc}"
            _, ok, js = abacate_request(p, "GET", cfg["apiKey"])
            if ok and js.get("data"):
                ch = normalize_charge(js["data"], cfg, v)
                out = {"ok": True, "id": ch["id"], "status": ch["status"], "expiresAt": ch["expiresAt"]}
                if ch["status"] == "PAID":
                    out["release"] = {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
                return self.send_json(200, out)

        return self.send_json(502, {"ok": False, "error": "Não foi possível consultar o status do PIX."})

    def handle_simular_pix(self, parsed):
        cfg = get_cfg()
        if not cfg["devMode"]:
            return self.send_json(403, {"ok": False, "error": "Simulação desativada em produção."})

        body = self.read_json_body()
        qs = urllib.parse.parse_qs(parsed.query)
        cid = str(body.get("id") or (qs.get("id") or [""])[0]).strip()
        ver = str(body.get("v") or (qs.get("v") or [""])[0]).strip()

        if cid.startswith("sandbox_pix_"):
            item = SANDBOX_STORE.get(cid)
            if not item:
                return self.send_json(404, {"ok": False, "error": "Cobrança de teste não encontrada."})
            item["status"] = "PAID"
            return self.send_json(
                200,
                {
                    "ok": True,
                    "id": cid,
                    "status": "PAID",
                    "release": {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]},
                },
            )

        order = ["v1", "v2"] if ver == "v1" else ["v2", "v1"]
        enc = urllib.parse.quote(cid)
        for v in order:
            p = f"/v2/transparents/simulate-payment?id={enc}" if v == "v2" else f"/v1/pixQrCode/simulate-payment?id={enc}"
            _, ok, js = abacate_request(p, "POST", cfg["apiKey"], {"metadata": {}})
            if ok and js.get("data"):
                ch = normalize_charge(js["data"], cfg, v)
                return self.send_json(
                    200,
                    {
                        "ok": True,
                        "id": ch["id"],
                        "status": ch["status"],
                        "release": {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
                        if ch["status"] == "PAID"
                        else None,
                    },
                )
        return self.send_json(400, {"ok": False, "error": "Falha ao simular pagamento na AbacatePay."})

    def handle_criar_cartao(self):
        try:
            body = self.read_json_body()
            name = str(body.get("name") or "").strip()
            email = str(body.get("email") or "").strip().lower()
            phone = only_digits(body.get("cellphone"))
            cpf = only_digits(body.get("taxId"))

            if len(name) < 3 or " " not in name:
                return self.send_json(400, {"ok": False, "error": "Informe seu nome e sobrenome."})
            if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", email):
                return self.send_json(400, {"ok": False, "error": "Informe um e-mail válido."})
            if len(phone) < 10 or len(phone) > 13:
                return self.send_json(400, {"ok": False, "error": "Informe um WhatsApp válido com DDD."})
            if not is_valid_cpf(cpf):
                return self.send_json(400, {"ok": False, "error": "CPF inválido. Confira os 11 dígitos."})

            cfg = get_cfg()
            host = self.headers.get("Host") or f"localhost:{PORT}"
            origin = f"http://{host}"

            if cfg["isLocalSandbox"]:
                cid = "sandbox_card_" + secrets.token_hex(6)
                ext = f"card_sandbox_{int(datetime.datetime.now().timestamp() * 1000)}"
                url = (
                    f"./acesso.html?metodo=cartao&ext={urllib.parse.quote(ext)}"
                    f"&id={urllib.parse.quote(cid)}&sandbox=1"
                )
                rec = {
                    "id": cid,
                    "externalId": ext,
                    "amount": cfg["amountCents"],
                    "status": "PENDING",
                    "url": url,
                }
                SANDBOX_STORE[cid] = rec
                SANDBOX_STORE[ext] = rec
                return self.send_json(200, {"ok": True, "devMode": True, "isLocalSandbox": True, "billing": rec})

            ext = f"diccao_card_{int(datetime.datetime.now().timestamp() * 1000)}"
            forced_ver = os.environ.get("ABACATEPAY_API_VERSION", "").strip().lower()
            customer_obj = {
                "name": name,
                "email": email,
                "cellphone": format_phone(phone),
                "taxId": format_cpf(cpf),
            }

            if forced_ver != "v1":
                prod_id = os.environ.get("ABACATEPAY_PRODUCT_ID", "").strip()
                last_v2_err = ""
                if not prod_id:
                    _, ok_pl, js_pl = abacate_request("/v2/products/list", "GET", cfg["apiKey"])
                    if ok_pl and isinstance(js_pl.get("data"), list):
                        for p in js_pl["data"]:
                            if p.get("price") == cfg["amountCents"]:
                                prod_id = p.get("id") or ""
                                break
                    elif not ok_pl:
                        last_v2_err = str(js_pl.get("error") or "")
                    if not prod_id and not last_v2_err:
                        _, ok_pc, js_pc = abacate_request(
                            "/v2/products/create",
                            "POST",
                            cfg["apiKey"],
                            {
                                "externalId": f"voz-diccao-pro-{cfg['amountCents']}",
                                "name": "Voz & Dicção Pro",
                                "price": cfg["amountCents"],
                                "currency": "BRL",
                                "description": "Acesso Vitalício ao Aplicativo + 2 Bônus Inclusos",
                            },
                        )
                        if ok_pc and isinstance(js_pc.get("data"), dict):
                            prod_id = js_pc["data"].get("id") or ""
                        else:
                            last_v2_err = str(js_pc.get("error") or "")

                if not prod_id and forced_ver == "v2":
                    return self.send_json(400, {"ok": False, "error": last_v2_err or "Defina ABACATEPAY_PRODUCT_ID ou libere permissão de Produtos na chave v2."})

                if prod_id:
                    cust_id = None
                    _, ok_cc, js_cc = abacate_request("/v2/customers/create", "POST", cfg["apiKey"], customer_obj)
                    if ok_cc and isinstance(js_cc.get("data"), dict):
                        cust_id = js_cc["data"].get("id")

                    v2_payload = {
                        "items": [{"id": prod_id, "quantity": 1}],
                        "methods": ["CARD"],
                        "returnUrl": f"{origin}/index.html#oferta",
                        "completionUrl": f"{origin}/acesso.html?metodo=cartao&ext={urllib.parse.quote(ext)}",
                        "externalId": ext,
                        "metadata": {"externalId": ext},
                    }
                    if cust_id:
                        v2_payload["customerId"] = cust_id

                    st2, ok2, js2 = abacate_request("/v2/checkouts/create", "POST", cfg["apiKey"], v2_payload)
                    if ok2 and isinstance(js2.get("data"), dict) and js2["data"].get("url"):
                        d = js2["data"]
                        return self.send_json(200, {
                            "ok": True,
                            "devMode": cfg["devMode"],
                            "isLocalSandbox": False,
                            "billing": {
                                "id": d.get("id"),
                                "externalId": ext,
                                "amount": d.get("amount") or cfg["amountCents"],
                                "status": str(d.get("status") or "PENDING").upper(),
                                "url": d.get("url"),
                            },
                        })
                    err2 = str(js2.get("error") or "")
                    if forced_ver == "v2" or ("version" not in err2.lower() and "mismatch" not in err2.lower() and st2 not in (401, 404)):
                        return self.send_json(400, {"ok": False, "error": err2 or "Erro AbacatePay Cartão v2"})

            payload = {
                "frequency": "ONE_TIME",
                "methods": ["CARD"],
                "products": [{
                    "externalId": "voz-diccao-pro",
                    "name": "Voz & Dicção Pro",
                    "description": "Acesso Vitalício ao Aplicativo + 2 Bônus Inclusos",
                    "quantity": 1,
                    "price": cfg["amountCents"],
                }],
                "returnUrl": f"{origin}/index.html#oferta",
                "completionUrl": f"{origin}/acesso.html?metodo=cartao&ext={urllib.parse.quote(ext)}",
                "customer": customer_obj,
                "externalId": ext,
                "metadata": {"externalId": ext},
            }
            st, ok, js = abacate_request("/v1/billing/create", "POST", cfg["apiKey"], payload)
            if ok and js.get("data") and js["data"].get("url"):
                d = js["data"]
                return self.send_json(200, {
                    "ok": True,
                    "devMode": cfg["devMode"],
                    "isLocalSandbox": False,
                    "billing": {
                        "id": d.get("id"),
                        "externalId": ext,
                        "amount": d.get("amount") or cfg["amountCents"],
                        "status": str(d.get("status") or "PENDING").upper(),
                        "url": d.get("url"),
                    },
                })
            return self.send_json(400, {"ok": False, "error": str(js.get("error") or "Erro AbacatePay Cartão")})
        except Exception as e:
            return self.send_json(500, {"ok": False, "error": str(e)})

    def handle_status_cartao(self, parsed):
        qs = urllib.parse.parse_qs(parsed.query)
        cid = (qs.get("id") or [""])[0].strip()
        ext = (qs.get("ext") or [""])[0].strip()
        sandbox_ok = (qs.get("sandbox") or [""])[0] == "1"
        cfg = get_cfg()

        if cid.startswith("sandbox_card_") or ext.startswith("card_sandbox_"):
            item = SANDBOX_STORE.get(cid) or SANDBOX_STORE.get(ext)
            if not item:
                return self.send_json(404, {"ok": False, "error": "Cobrança de teste não encontrada."})
            if sandbox_ok:
                item["status"] = "PAID"
            res = {"ok": True, "id": item["id"], "status": item["status"]}
            if item["status"] == "PAID":
                res["release"] = {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
            return self.send_json(200, res)

        forced_ver = os.environ.get("ABACATEPAY_API_VERSION", "").strip().lower()
        paths = ["/v1/billing/list", "/v2/checkouts/list"] if forced_ver == "v1" else ["/v2/checkouts/list", "/v1/billing/list"]
        for p in paths:
            _, ok, js = abacate_request(p, "GET", cfg["apiKey"])
            if ok and isinstance(js.get("data"), list):
                for b in js["data"]:
                    meta = b.get("metadata") or {}
                    if (cid and b.get("id") == cid) or (ext and (b.get("externalId") == ext or meta.get("externalId") == ext)):
                        raw_st = str(b.get("status") or "PENDING").upper()
                        is_paid = raw_st in ("PAID", "COMPLETED", "APPROVED")
                        out = {"ok": True, "id": b.get("id"), "status": "PAID" if is_paid else raw_st}
                        if is_paid:
                            out["release"] = {"appUrl": cfg["appUrl"], "accessCode": cfg["accessCode"]}
                        return self.send_json(200, out)

        return self.send_json(404, {"ok": False, "error": "Pagamento no cartão ainda não localizado."})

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
    print(f"Servidor local rodando em http://localhost:{PORT}")
    server.serve_forever()
