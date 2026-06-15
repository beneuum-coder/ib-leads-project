// Google Apps Script — IB线索云端同步层（09架构）
// Sheet1列顺序：
// 时间戳(1)|提交人(2)|平台(3)|客户链接(4)|国家(5)|备注(6)|同步状态(7)|标准化链接(8)|客户名字(9)|客户类型(10)|错误信息(11)

var SHEET_NAME = "Sheet1";
var ROUTING_SHEET_NAME = "路由配置";

var COL_TS = 1;
var COL_SUB = 2;
var COL_PLATFORM = 3;
var COL_URL = 4;
var COL_COUNTRY = 5;
var COL_NOTE = 6;
var COL_STATUS = 7;
var COL_NORM = 8;
var COL_NAME = 9;
var COL_TYPE = 10;
var COL_ERROR = 11;

var OPENAPI_BASE = "https://open.larksuite.com/open-apis";
var FIXED_SOURCE = "社媒";
var FIXED_CHANNEL = "社媒";

var LARK_FIELD_TIME = "时间";
var LARK_FIELD_NAME = "姓名";
var LARK_FIELD_COUNTRY = "国家";
var LARK_FIELD_CONTACT = "联系方式";
var LARK_FIELD_SOURCE = "来源";
var LARK_FIELD_CUSTOMER_TYPE = "客户类型";
var LARK_FIELD_CHANNEL = "联系渠道";
var LARK_FIELD_RECORD = "记录";
var LARK_FIELD_MEMBER = "成员";

function getSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
}

function getRoutingSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ROUTING_SHEET_NAME);
}

// 手动运行一次可创建「路由配置」Tab和表头；真实app_token/table_id请在表格里填写，不要提交到GitHub。
function setupRoutingConfigTemplate() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ROUTING_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(ROUTING_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["提交人", "app_token", "table_id"]);
    getDefaultRoutes().forEach(function(route) {
      sheet.appendRow(route);
    });
  }
}

function getDefaultRoutes() {
  return [
    ["Rita EU", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Kelly Lin", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Dylon You", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Evelyn Li", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Zizzy Zhong", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Daisy Tu", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Elroy Chuan", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"],
    ["Seven Meng", "PASTE_APP_TOKEN_HERE", "PASTE_TABLE_ID_HERE"]
  ];
}

// ── URL 标准化（07号文档规则）────────────────────────────────────────────────
function normalizeUrl(url) {
  if (!url) return "";
  try {
    var s = url.toLowerCase().trim();
    s = s.replace(/^https?:\/\//, "");
    if (s.indexOf("profile.php") !== -1) {
      var idMatch = s.match(/[?&]id=([^&]+)/);
      if (idMatch) {
        var base = s.split("?")[0].replace(/\/+$/, "");
        return base + "?id=" + idMatch[1];
      }
    }
    return s.split("?")[0].split("#")[0].replace(/\/+$/, "");
  } catch (e) {
    return String(url).toLowerCase().trim();
  }
}

// ── doPost ───────────────────────────────────────────────────────────────────
function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    if (body.action === "markSynced") return markSynced(body);
    return appendLead(body);
  } catch (err) {
    return jsonResp({ status: "error", message: err.message });
  }
}

function appendLead(body) {
  var sheet = getSheet();
  var now = new Date().toISOString();
  var rawUrl = body.url || "";
  sheet.appendRow([
    now,
    body.submitter || "",
    body.platform || "",
    rawUrl,
    body.country || "",
    body.note || "",
    "待同步",
    normalizeUrl(rawUrl),
    body.customerName || "",
    body.customerType || "",
    ""
  ]);

  var rowIndex = sheet.getLastRow();
  var syncResult = trySyncRow(rowIndex);
  return jsonResp({
    status: "ok",
    rowIndex: rowIndex,
    syncStatus: syncResult.ok ? "已同步" : "待重试",
    syncMessage: syncResult.message || ""
  });
}

function markSynced(body) {
  var sheet = getSheet();
  var indexes = body.rowIndexes;
  if (!Array.isArray(indexes) || indexes.length === 0) {
    return jsonResp({ status: "error", message: "rowIndexes 为空" });
  }
  indexes.forEach(function(i) {
    sheet.getRange(i, COL_STATUS).setValue("已同步");
    sheet.getRange(i, COL_ERROR).setValue("");
  });
  return jsonResp({ status: "ok", updated: indexes.length });
}

// ── doGet ────────────────────────────────────────────────────────────────────
function doGet(e) {
  try {
    var action = e.parameter.action;
    if (action === "getPending") return getPending();
    if (action === "getHistory") return getHistory(e.parameter.url || "");
    return jsonResp({ status: "error", message: "未知 action" });
  } catch (err) {
    return jsonResp({ status: "error", message: err.message });
  }
}

function getPending() {
  var sheet = getSheet();
  var data = sheet.getDataRange().getValues();
  var result = [];
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var status = row[COL_STATUS - 1];
    if (status === "待同步" || status === "待重试") {
      result.push(rowToObject(i + 1, row));
    }
  }
  return jsonResp({ status: "ok", data: result });
}

function getHistory(rawUrl) {
  var target = normalizeUrl(rawUrl);
  if (!target) return jsonResp({ status: "ok", data: [] });

  var sheet = getSheet();
  var data = sheet.getDataRange().getValues();
  var result = [];
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var norm = row[COL_NORM - 1] || normalizeUrl(row[COL_URL - 1]);
    if (norm === target) {
      result.push({
        timestamp: row[COL_TS - 1],
        submitter: row[COL_SUB - 1],
        platform: row[COL_PLATFORM - 1],
        country: row[COL_COUNTRY - 1],
        note: row[COL_NOTE - 1],
        customerName: row[COL_NAME - 1] || "",
        customerType: row[COL_TYPE - 1] || ""
      });
    }
  }
  result.sort(function(a, b) {
    return new Date(b.timestamp) - new Date(a.timestamp);
  });
  return jsonResp({ status: "ok", data: result });
}

// ── 重试机制：Apps Script触发器绑定此函数 ─────────────────────────────────────
function retryPending() {
  var sheet = getSheet();
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var status = data[i][COL_STATUS - 1];
    if (status === "待同步" || status === "待重试") {
      trySyncRow(i + 1);
    }
  }
}

function trySyncRow(rowIndex) {
  try {
    syncRowToLark(rowIndex);
    getSheet().getRange(rowIndex, COL_STATUS).setValue("已同步");
    getSheet().getRange(rowIndex, COL_ERROR).setValue("");
    return { ok: true };
  } catch (err) {
    var message = err && err.message ? err.message : String(err);
    getSheet().getRange(rowIndex, COL_STATUS).setValue("待重试");
    getSheet().getRange(rowIndex, COL_ERROR).setValue(message);
    return { ok: false, message: message };
  }
}

// ── 核心：Sheet行 → 飞书一行一客户/记录追加 ───────────────────────────────────
function syncRowToLark(rowIndex) {
  var sheet = getSheet();
  var values = sheet.getRange(rowIndex, 1, 1, COL_ERROR).getValues()[0];
  var row = rowToObject(rowIndex, values);
  var route = findRoute(row.submitter);
  var existing = findExistingCustomer(route.appToken, route.tableId, row.normUrl);

  if (existing) {
    updateCustomer(route.appToken, route.tableId, existing.record_id, buildUpdateFields(row, existing.fields[LARK_FIELD_RECORD] || ""));
  } else {
    createCustomer(route.appToken, route.tableId, buildCreateFields(row));
  }
}

function rowToObject(rowIndex, row) {
  return {
    rowIndex: rowIndex,
    timestamp: row[COL_TS - 1],
    submitter: row[COL_SUB - 1],
    platform: row[COL_PLATFORM - 1],
    url: row[COL_URL - 1],
    country: row[COL_COUNTRY - 1],
    note: row[COL_NOTE - 1],
    normUrl: row[COL_NORM - 1] || normalizeUrl(row[COL_URL - 1]),
    customerName: row[COL_NAME - 1] || "",
    customerType: row[COL_TYPE - 1] || "",
    error: row[COL_ERROR - 1] || ""
  };
}

function findRoute(submitter) {
  var sheet = getRoutingSheet();
  if (!sheet) throw new Error("缺少「路由配置」Tab");
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(submitter).trim()) {
      var appToken = String(data[i][1] || "").trim();
      var tableId = String(data[i][2] || "").trim();
      if (!appToken || !tableId) throw new Error("路由配置不完整：" + submitter);
      return { appToken: appToken, tableId: tableId };
    }
  }
  throw new Error("未找到路由配置：" + submitter);
}

function findExistingCustomer(appToken, tableId, normUrl) {
  if (!normUrl) return null;
  var pageToken = "";
  do {
    var path = "/bitable/v1/apps/" + encodeURIComponent(appToken) +
      "/tables/" + encodeURIComponent(tableId) + "/records?page_size=500" +
      (pageToken ? "&page_token=" + encodeURIComponent(pageToken) : "");
    var resp = larkRequest("GET", path, null);
    var items = (resp.data && resp.data.items) || [];
    for (var i = 0; i < items.length; i++) {
      var fields = items[i].fields || {};
      var contact = fields[LARK_FIELD_CONTACT] || "";
      if (normalizeUrl(contact) === normUrl) return items[i];
    }
    pageToken = resp.data && resp.data.has_more ? resp.data.page_token : "";
  } while (pageToken);
  return null;
}

function createCustomer(appToken, tableId, fields) {
  larkRequest(
    "POST",
    "/bitable/v1/apps/" + encodeURIComponent(appToken) + "/tables/" + encodeURIComponent(tableId) + "/records",
    { fields: fields }
  );
}

function updateCustomer(appToken, tableId, recordId, fields) {
  larkRequest(
    "PUT",
    "/bitable/v1/apps/" + encodeURIComponent(appToken) + "/tables/" + encodeURIComponent(tableId) + "/records/" + encodeURIComponent(recordId),
    { fields: fields }
  );
}

function buildCreateFields(row) {
  var fields = {};
  fields[LARK_FIELD_NAME] = row.customerName;
  fields[LARK_FIELD_COUNTRY] = row.country;
  fields[LARK_FIELD_CONTACT] = row.url;
  fields[LARK_FIELD_SOURCE] = FIXED_SOURCE;
  fields[LARK_FIELD_CUSTOMER_TYPE] = row.customerType;
  fields[LARK_FIELD_CHANNEL] = FIXED_CHANNEL;
  fields[LARK_FIELD_RECORD] = formatFollowup(row);
  fields[LARK_FIELD_MEMBER] = row.submitter;
  var ts = parseTimestampMs(row.timestamp);
  if (ts !== null) fields[LARK_FIELD_TIME] = ts;
  return compactFields(fields);
}

function buildUpdateFields(row, existingRecord) {
  var recordText = String(existingRecord || "").trim();
  var fields = {};
  fields[LARK_FIELD_RECORD] = recordText ? recordText + "\n" + formatFollowup(row) : formatFollowup(row);
  if (row.customerName) fields[LARK_FIELD_NAME] = row.customerName;
  if (row.country) fields[LARK_FIELD_COUNTRY] = row.country;
  if (row.customerType) fields[LARK_FIELD_CUSTOMER_TYPE] = row.customerType;
  return compactFields(fields);
}

function compactFields(fields) {
  var out = {};
  Object.keys(fields).forEach(function(key) {
    if (fields[key] !== "" && fields[key] !== null && fields[key] !== undefined) {
      out[key] = fields[key];
    }
  });
  return out;
}

function formatFollowup(row) {
  var note = String(row.note || "").trim() || "（无备注）";
  return "[" + formatDateYmd(row.timestamp) + "] " + note;
}

function formatDateYmd(value) {
  var d = value ? new Date(value) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  return Utilities.formatDate(d, "Asia/Shanghai", "yyyy-MM-dd");
}

function parseTimestampMs(value) {
  if (!value) return null;
  var d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.getTime();
}

// ── 飞书鉴权/请求 ───────────────────────────────────────────────────────────
function getLarkToken() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get("LARK_TENANT_ACCESS_TOKEN");
  if (cached) return cached;

  var props = PropertiesService.getScriptProperties();
  var appId = props.getProperty("LARK_APP_ID");
  var appSecret = props.getProperty("LARK_APP_SECRET");
  if (!appId || !appSecret) {
    throw new Error("缺少脚本属性 LARK_APP_ID / LARK_APP_SECRET");
  }

  var resp = UrlFetchApp.fetch(OPENAPI_BASE + "/auth/v3/tenant_access_token/internal", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    muteHttpExceptions: true
  });
  var data = parseLarkResponse(resp);
  var token = data.tenant_access_token;
  if (!token) throw new Error("飞书 token 响应缺少 tenant_access_token");
  cache.put("LARK_TENANT_ACCESS_TOKEN", token, 6900);
  return token;
}

function larkRequest(method, path, body) {
  var options = {
    method: method.toLowerCase(),
    contentType: "application/json",
    headers: { Authorization: "Bearer " + getLarkToken() },
    muteHttpExceptions: true
  };
  if (body !== null && body !== undefined) {
    options.payload = JSON.stringify(body);
  }
  var resp = UrlFetchApp.fetch(OPENAPI_BASE + path, options);
  return parseLarkResponse(resp);
}

function parseLarkResponse(resp) {
  var status = resp.getResponseCode();
  var text = resp.getContentText();
  var data = text ? JSON.parse(text) : {};
  if (status < 200 || status >= 300 || (data.code !== 0 && data.code !== undefined)) {
    throw new Error("飞书API失败 HTTP " + status + ": " + text);
  }
  return data;
}

// ── 工具 ─────────────────────────────────────────────────────────────────────
function jsonResp(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
