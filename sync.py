"""
IB线索同步脚本（整合 03 + 05 + 06 + 07 + 08）

流程：
Google Sheet（待同步，一行一次跟进）→ 按提交人路由 →
飞书 Bitable（一行一个客户，记录字段追加跟进）→ 标记已同步

用法：
  python sync.py
  python sync.py --loop
  python sync.py --loop --interval 45
  python sync.py --list-fields
"""
from __future__ import annotations

import argparse
import http.client
import json
import logging
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional, Tuple, Union

# ── 配置区 ───────────────────────────────────────────────────────────────────
APPS_SCRIPT_URL = "PASTE_APPS_SCRIPT_WEB_APP_URL_HERE"

# 飞书应用凭证（所有销售的表共用同一个应用）
LARK_APP_ID     = "PASTE_LARK_APP_ID_HERE"
LARK_APP_SECRET = "PASTE_LARK_APP_SECRET_HERE"

OPENAPI_BASE   = "https://open.larksuite.com/open-apis"
ROUTING_FILE   = Path(__file__).parent / "submitter-routing.json"
TOKEN_CACHE    = Path(__file__).parent / ".token_cache.json"
LOG_FILE       = Path(__file__).parent / "sync.log"

DEFAULT_POLL_INTERVAL_SECONDS = 45

LARK_FIELD_TIME = "时间"
LARK_FIELD_NAME = "姓名"
LARK_FIELD_COUNTRY = "国家"
LARK_FIELD_CONTACT = "联系方式"
LARK_FIELD_SOURCE = "来源"
LARK_FIELD_CUSTOMER_TYPE = "客户类型"
LARK_FIELD_CHANNEL = "联系渠道"
LARK_FIELD_RECORD = "记录"
LARK_FIELD_MEMBER = "成员"

FIXED_SOURCE = "社媒"
FIXED_CHANNEL = "社媒"
# ─────────────────────────────────────────────────────────────────────────────

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[
        logging.FileHandler(LOG_FILE, encoding="utf-8"),
        logging.StreamHandler(sys.stdout),
    ],
)
log = logging.getLogger(__name__)


# ── URL 标准化（与 Code.gs 的 07 号规则保持一致）────────────────────────────
def normalize_url(url: str) -> str:
    if not url:
        return ""
    try:
        s = url.strip().lower()
        s = s.removeprefix("https://").removeprefix("http://")
        parsed = urllib.parse.urlsplit("https://" + s)
        path = parsed.path.rstrip("/")
        query = urllib.parse.parse_qs(parsed.query)
        if "profile.php" in path and query.get("id"):
            return f"{parsed.netloc}{path}?id={query['id'][0]}"
        return f"{parsed.netloc}{path}".rstrip("/")
    except Exception:
        return url.strip().lower()


# ── 飞书 Token / HTTP ────────────────────────────────────────────────────────
def get_token() -> str:
    cache = {}
    if TOKEN_CACHE.exists():
        try:
            cache = json.loads(TOKEN_CACHE.read_text(encoding="utf-8"))
        except Exception:
            pass
    now = int(time.time())
    if cache.get("tenant_access_token") and int(cache.get("expires_at", 0)) - now > 300:
        return cache["tenant_access_token"]

    body = json.dumps({"app_id": LARK_APP_ID, "app_secret": LARK_APP_SECRET}).encode()
    req = urllib.request.Request(
        f"{OPENAPI_BASE}/auth/v3/tenant_access_token/internal",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    resp = json.loads(urllib.request.urlopen(req).read())
    if resp.get("code") != 0:
        raise RuntimeError(f"获取飞书 token 失败: {resp}")
    token = resp["tenant_access_token"]
    TOKEN_CACHE.write_text(
        json.dumps({"tenant_access_token": token, "expires_at": now + int(resp.get("expire", 7200))}),
        encoding="utf-8",
    )
    return token


def lark_request(method: str, path: str, body: Optional[dict] = None) -> dict:
    token = get_token()
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        OPENAPI_BASE + path,
        data=data,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    if method != "GET":
        req.get_method = lambda: method
    resp = json.loads(urllib.request.urlopen(req).read())
    if resp.get("code") not in (0, None):
        raise RuntimeError(f"飞书 API 错误: {resp}")
    return resp


def read_json(req_or_url: Union[urllib.request.Request, str], timeout: int = 30, retries: int = 3) -> dict:
    last_error: Optional[Exception] = None
    for attempt in range(1, retries + 1):
        try:
            raw = urllib.request.urlopen(req_or_url, timeout=timeout).read()
            return json.loads(raw)
        except http.client.IncompleteRead as exc:
            last_error = exc
            if exc.partial:
                try:
                    return json.loads(exc.partial)
                except Exception:
                    pass
            log.warning(f"HTTP 响应读取中断，重试 {attempt}/{retries}。")
            time.sleep(1)
        except Exception as exc:
            last_error = exc
            if attempt >= retries:
                break
            log.warning(f"HTTP 请求失败，重试 {attempt}/{retries}: {exc}")
            time.sleep(1)
    raise RuntimeError(f"HTTP JSON 请求失败: {last_error}")


# ── Google Sheet 接口 ─────────────────────────────────────────────────────────
def get_pending() -> list[dict[str, Any]]:
    req = urllib.request.Request(
        APPS_SCRIPT_URL + "?action=getPending",
        headers={"Accept": "application/json", "Accept-Encoding": "identity", "Connection": "close"},
    )
    resp = read_json(req)
    if resp.get("status") != "ok":
        raise RuntimeError(f"getPending 失败: {resp}")
    return resp.get("data", [])


def mark_synced(row_indexes: list[int]) -> None:
    if not row_indexes:
        return
    body = json.dumps({"action": "markSynced", "rowIndexes": row_indexes}).encode()
    req = urllib.request.Request(
        APPS_SCRIPT_URL,
        data=body,
        headers={
            "Content-Type": "text/plain;charset=utf-8",
            "Accept": "application/json",
            "Accept-Encoding": "identity",
            "Connection": "close",
        },
    )
    resp = read_json(req)
    if resp.get("status") != "ok":
        raise RuntimeError(f"markSynced 失败: {resp}")


# ── 路由配置 ──────────────────────────────────────────────────────────────────
def load_routing() -> dict:
    if not ROUTING_FILE.exists():
        raise FileNotFoundError(f"找不到路由配置文件: {ROUTING_FILE}")
    return json.loads(ROUTING_FILE.read_text(encoding="utf-8"))


def resolve_target(routing: dict, submitter: str) -> Tuple[str, str]:
    if submitter not in routing or submitter.startswith("_"):
        raise KeyError(submitter)
    config = routing[submitter]
    return config["app_token"], config["table_id"]


# ── 数据转换 ──────────────────────────────────────────────────────────────────
def parse_timestamp_ms(value: Any) -> Optional[int]:
    if not value:
        return None
    if isinstance(value, (int, float)):
        return int(value)
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return int(dt.timestamp() * 1000)
    except Exception:
        return None


def record_date(value: Any) -> str:
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except Exception:
        dt = datetime.now(timezone.utc)
    return dt.strftime("%Y-%m-%d")


def format_followup(row: dict[str, Any]) -> str:
    note = str(row.get("note") or "").strip()
    if not note:
        note = "（无备注）"
    return f"[{record_date(row.get('timestamp'))}] {note}"


def build_create_fields(row: dict[str, Any]) -> dict[str, Any]:
    fields: dict[str, Any] = {
        LARK_FIELD_NAME: str(row.get("customerName") or "").strip(),
        LARK_FIELD_COUNTRY: str(row.get("country") or "").strip(),
        LARK_FIELD_CONTACT: str(row.get("url") or "").strip(),
        LARK_FIELD_SOURCE: FIXED_SOURCE,
        LARK_FIELD_CUSTOMER_TYPE: str(row.get("customerType") or "").strip(),
        LARK_FIELD_CHANNEL: FIXED_CHANNEL,
        LARK_FIELD_RECORD: format_followup(row),
        LARK_FIELD_MEMBER: str(row.get("submitter") or "").strip(),
    }
    ts_ms = parse_timestamp_ms(row.get("timestamp"))
    if ts_ms is not None:
        fields[LARK_FIELD_TIME] = ts_ms
    return {k: v for k, v in fields.items() if v not in ("", None)}


def build_update_fields(row: dict[str, Any], existing_record: str) -> dict[str, Any]:
    new_line = format_followup(row)
    record_text = existing_record.strip()
    fields: dict[str, Any] = {
        LARK_FIELD_RECORD: f"{record_text}\n{new_line}" if record_text else new_line,
    }
    if row.get("country"):
        fields[LARK_FIELD_COUNTRY] = str(row["country"]).strip()
    if row.get("customerType"):
        fields[LARK_FIELD_CUSTOMER_TYPE] = str(row["customerType"]).strip()
    if row.get("customerName"):
        fields[LARK_FIELD_NAME] = str(row["customerName"]).strip()
    return fields


# ── 飞书记录查找 / 创建 / 更新 ────────────────────────────────────────────────
def list_bitable_records(app_token: str, table_id: str) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    page_token = ""
    while True:
        params = {"page_size": "500"}
        if page_token:
            params["page_token"] = page_token
        path = (
            f"/bitable/v1/apps/{app_token}/tables/{table_id}/records?"
            + urllib.parse.urlencode(params)
        )
        resp = lark_request("GET", path)
        data = resp.get("data", {})
        records.extend(data.get("items", []))
        if not data.get("has_more"):
            return records
        page_token = data.get("page_token", "")
        if not page_token:
            return records


def find_existing_customer(app_token: str, table_id: str, norm_url: str) -> Optional[dict[str, Any]]:
    if not norm_url:
        return None
    for item in list_bitable_records(app_token, table_id):
        fields = item.get("fields", {})
        contact = str(fields.get(LARK_FIELD_CONTACT) or "")
        if normalize_url(contact) == norm_url:
            return item
    return None


def create_customer(app_token: str, table_id: str, fields: dict[str, Any]) -> None:
    lark_request(
        "POST",
        f"/bitable/v1/apps/{app_token}/tables/{table_id}/records",
        {"fields": fields},
    )


def update_customer(app_token: str, table_id: str, record_id: str, fields: dict[str, Any]) -> None:
    lark_request(
        "PUT",
        f"/bitable/v1/apps/{app_token}/tables/{table_id}/records/{record_id}",
        {"fields": fields},
    )


# ── list-fields 工具 ──────────────────────────────────────────────────────────
def format_options(field: dict[str, Any]) -> str:
    options: list[str] = []

    def walk(value: Any) -> None:
        if isinstance(value, dict):
            if "name" in value and any(key in value for key in ("id", "color", "type")):
                options.append(str(value["name"]))
            for child in value.values():
                walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    walk(field.get("property") or field.get("ui_property") or {})
    return "；选项：" + " / ".join(options) if options else ""


def list_fields(app_token: str, table_id: str) -> None:
    resp = lark_request("GET", f"/bitable/v1/apps/{app_token}/tables/{table_id}/fields?page_size=100")
    print(f"飞书表 {app_token}/{table_id} 字段列表：")
    for field in resp.get("data", {}).get("items", []):
        print(
            f"  [{field['field_id']}] {field['field_name']}  "
            f"type={field['type']}{format_options(field)}"
        )


# ── 主流程 ────────────────────────────────────────────────────────────────────
def sync_once() -> None:
    routing = load_routing()
    pending = get_pending()
    if not pending:
        log.info("没有待同步数据。")
        return
    log.info(f"拉取到 {len(pending)} 条待同步数据。")

    synced_rows: list[int] = []
    for row in pending:
        submitter = str(row.get("submitter") or "").strip()
        try:
            app_token, table_id = resolve_target(routing, submitter)
        except KeyError:
            log.warning(f"未知提交人「{submitter}」，跳过第 {row['rowIndex']} 行（下次重试）")
            continue

        norm_url = str(row.get("normUrl") or "").strip() or normalize_url(str(row.get("url") or ""))
        try:
            existing = find_existing_customer(app_token, table_id, norm_url)
            if existing:
                fields = existing.get("fields", {})
                update_customer(
                    app_token,
                    table_id,
                    existing["record_id"],
                    build_update_fields(row, str(fields.get(LARK_FIELD_RECORD) or "")),
                )
                log.info(f"第 {row['rowIndex']} 行：更新已有客户，追加记录。")
            else:
                create_customer(app_token, table_id, build_create_fields(row))
                log.info(f"第 {row['rowIndex']} 行：创建新客户。")
            synced_rows.append(int(row["rowIndex"]))
        except Exception as exc:
            log.error(f"第 {row.get('rowIndex')} 行同步失败，保留待同步状态以便重试：{exc}")

    if synced_rows:
        mark_synced(synced_rows)
        log.info(f"标记 {len(synced_rows)} 行已同步。")
    else:
        log.info("本次无记录成功同步。")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--loop", action="store_true", help="持续轮询同步")
    parser.add_argument(
        "--interval",
        type=int,
        default=DEFAULT_POLL_INTERVAL_SECONDS,
        help="轮询间隔秒数，建议 30-60 秒",
    )
    parser.add_argument("--list-fields", action="store_true", help="列出第一个销售目标表字段")
    parser.add_argument("--list-pending", action="store_true", help="只列出当前待同步行，不写入飞书")
    parser.add_argument("--mark-synced", nargs="+", type=int, help="只把指定 Sheet 行号标记为已同步")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    routing = load_routing()

    if args.list_fields:
        for key, val in routing.items():
            if not key.startswith("_") and "app_token" in val:
                list_fields(val["app_token"], val["table_id"])
                break
        return

    if args.list_pending:
        for row in get_pending():
            print(
                f"row={row.get('rowIndex')} submitter={row.get('submitter')} "
                f"name={row.get('customerName')} type={row.get('customerType')} "
                f"url={row.get('url')} note={row.get('note')}"
            )
        return

    if args.mark_synced:
        mark_synced(args.mark_synced)
        log.info(f"已请求标记 {len(args.mark_synced)} 行为已同步：{args.mark_synced}")
        return

    if args.loop:
        interval = min(60, max(30, args.interval))
        log.info(f"启动持续同步轮询，间隔 {interval} 秒。")
        while True:
            try:
                sync_once()
            except Exception as exc:
                log.error(f"本轮同步失败：{exc}")
            time.sleep(interval)
    else:
        sync_once()


if __name__ == "__main__":
    main()
