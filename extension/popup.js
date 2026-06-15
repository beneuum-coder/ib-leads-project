// ── 配置（由 extension/config.js 提供，本文件不提交真实URL）───────────────
const APPS_SCRIPT_URL = (window.LEADS_CONFIG && window.LEADS_CONFIG.APPS_SCRIPT_URL) || "";

// 06号文档：团队销售名单，必须与 submitter-routing.json 的 key 完全一致
const SALESPERSON_LIST = [
  "Rita EU",
  "Kelly Lin",
  "Dylon You",
  "Evelyn Li",
  "Zizzy Zhong",
  "Daisy Tu",
  "Elroy Chuan",
  "Seven Meng",
];

const CUSTOMER_TYPE_LIST = ["IB", "CPA", "直客"];
// ─────────────────────────────────────────────────────────────────────────────

// ── DOM refs ──────────────────────────────────────────────────────────────────
const setupOverlay  = document.getElementById("setupOverlay");
const stepPick      = document.getElementById("stepPick");
const stepConfirm   = document.getElementById("stepConfirm");
const nameSelect    = document.getElementById("nameSelect");
const pickBtn       = document.getElementById("pickBtn");
const confirmBtn    = document.getElementById("confirmBtn");
const rePickBtn     = document.getElementById("rePickBtn");
const confirmName   = document.getElementById("confirmName");
const currentUser   = document.getElementById("currentUser");
const urlDisplay    = document.getElementById("urlDisplay");
const platformTag   = document.getElementById("platformTag");
const historySection = document.getElementById("historySection");
const historyTitle  = document.getElementById("historyTitle");
const historyList   = document.getElementById("historyList");
const histLoading   = document.getElementById("histLoading");
const refreshBtn    = document.getElementById("refreshBtn");
const customerNameInput = document.getElementById("customerNameInput");
const customerTypeSelect = document.getElementById("customerTypeSelect");
const countryInput  = document.getElementById("countryInput");
const noteInput     = document.getElementById("noteInput");
const submitBtn     = document.getElementById("submitBtn");
const statusMsg     = document.getElementById("statusMsg");
const changeSubmitter = document.getElementById("changeSubmitter");

let currentUrl      = "";
let currentPlatform = "Other";

// ── 初始化下拉列表 ────────────────────────────────────────────────────────────
SALESPERSON_LIST.forEach((name) => {
  const opt = document.createElement("option");
  opt.value = name;
  opt.textContent = name;
  nameSelect.appendChild(opt);
});

CUSTOMER_TYPE_LIST.forEach((type) => {
  const opt = document.createElement("option");
  opt.value = type;
  opt.textContent = type;
  customerTypeSelect.appendChild(opt);
});

// ── 平台识别 ──────────────────────────────────────────────────────────────────
function detectPlatform(url) {
  try {
    const host = new URL(url).hostname;
    if (host.includes("instagram.com")) return "Instagram";
    if (host.includes("facebook.com"))  return "Facebook";
    if (host.includes("linkedin.com"))  return "LinkedIn";
  } catch (_) {}
  return "Other";
}

const TAG_CLASS = {
  Instagram: "tag-Instagram",
  Facebook:  "tag-Facebook",
  LinkedIn:  "tag-LinkedIn",
  Other:     "tag-Other",
};

// ── 日期格式化 ────────────────────────────────────────────────────────────────
function fmtDate(ts) {
  try {
    const d = new Date(ts);
    return `${d.getMonth()+1}月${d.getDate()}日 ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
  } catch (_) { return String(ts).slice(0, 16); }
}

function escHtml(s) {
  return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

// ── 历史记录 ──────────────────────────────────────────────────────────────────
function loadHistory(url, isRefresh = false) {
  if (!url) return;
  if (!APPS_SCRIPT_URL) {
    histLoading.textContent = "插件未配置，请联系管理员";
    histLoading.style.display = "block";
    return;
  }
  histLoading.textContent = "加载中…";
  histLoading.style.display = "block";
  Array.from(historyList.children).forEach((el) => {
    if (el !== histLoading) el.remove();
  });
  if (isRefresh) refreshBtn.classList.add("spinning");

  fetch(`${APPS_SCRIPT_URL}?action=getHistory&url=${encodeURIComponent(url)}`)
    .then((r) => r.json())
    .then((res) => {
      refreshBtn.classList.remove("spinning");
      histLoading.style.display = "none";
      const items = res.data || [];
      if (!items.length) { historySection.style.display = "none"; return; }

      historyTitle.textContent = `历史跟进记录（${items.length} 条）`;
      historySection.style.display = "block";

      // 国家预填（最新一条，且当前输入框为空时才填）
      if (items[0].country && !countryInput.value) {
        countryInput.value = items[0].country;
      }
      if (items[0].customerName && !customerNameInput.value) {
        customerNameInput.value = items[0].customerName;
      }
      if (items[0].customerType && !customerTypeSelect.value) {
        customerTypeSelect.value = items[0].customerType;
      }

      items.forEach((item) => {
        const div = document.createElement("div");
        div.className = "histItem";
        div.innerHTML = `
          <div class="histDate">${fmtDate(item.timestamp)}</div>
          <div class="histNote">${escHtml(item.note) || "<span style='color:#bbb'>（无备注）</span>"}</div>
          <div class="histMeta">${escHtml(item.submitter)}${item.customerName ? " · " + escHtml(item.customerName) : ""}${item.country ? " · " + escHtml(item.country) : ""}${item.customerType ? " · " + escHtml(item.customerType) : ""}</div>`;
        historyList.appendChild(div);
      });
    })
    .catch(() => {
      refreshBtn.classList.remove("spinning");
      histLoading.textContent = "历史加载失败，可点击 ↻ 重试";
    });
}

refreshBtn.addEventListener("click", () => loadHistory(currentUrl, true));

// ── 页面初始化（先显示 Tab URL，再检查提交人） ────────────────────────────────
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const url = tabs[0]?.url || "";
  currentUrl      = url;
  currentPlatform = detectPlatform(url);

  urlDisplay.textContent  = url || "（无法获取页面链接）";
  platformTag.textContent = currentPlatform;
  platformTag.className   = "platformTag " + (TAG_CLASS[currentPlatform] || "tag-Other");

  loadHistory(url);   // 非阻塞
});

// ── 提交人身份检查 ────────────────────────────────────────────────────────────
chrome.storage.local.get("submitterName", (res) => {
  if (res.submitterName) {
    currentUser.textContent = "当前账号：" + res.submitterName;
  } else {
    showSetupOverlay();
  }
});

function showSetupOverlay() {
  setupOverlay.style.display = "flex";
  stepPick.style.display     = "flex";
  stepConfirm.style.display  = "none";
  nameSelect.value           = "";
}

// 步骤1：点"下一步"→进确认步
pickBtn.addEventListener("click", () => {
  const chosen = nameSelect.value;
  if (!chosen) { nameSelect.style.borderColor = "#e53935"; return; }
  nameSelect.style.borderColor = "";
  confirmName.textContent = chosen;
  stepPick.style.display    = "none";
  stepConfirm.style.display = "flex";
});

// 步骤2：确认
confirmBtn.addEventListener("click", () => {
  const name = confirmName.textContent;
  chrome.storage.local.set({ submitterName: name }, () => {
    currentUser.textContent       = "当前账号：" + name;
    setupOverlay.style.display    = "none";
  });
});

// 步骤2：重新选择
rePickBtn.addEventListener("click", () => {
  stepConfirm.style.display = "none";
  stepPick.style.display    = "flex";
  nameSelect.value          = "";
});

// 修改提交人入口（走完整流程）
changeSubmitter.addEventListener("click", showSetupOverlay);

// ── 提交记录 ──────────────────────────────────────────────────────────────────
submitBtn.addEventListener("click", () => {
  const customerName = customerNameInput.value.trim();
  const customerType = customerTypeSelect.value;
  const country = countryInput.value.trim();
  if (!APPS_SCRIPT_URL) { setStatus("插件未配置，请联系管理员", "err"); return; }
  if (!currentUrl) { setStatus("无法获取页面链接", "err"); return; }
  if (!customerName) { setStatus("请填写客户名字", "err"); return; }
  if (!customerType) { setStatus("请选择客户类型", "err"); return; }
  if (!country)    { setStatus("请填写国家", "err"); return; }

  chrome.storage.local.get("submitterName", (res) => {
    const submitter = res.submitterName || "未知";
    const payload   = {
      submitter,
      platform: currentPlatform,
      url: currentUrl,
      customerName,
      customerType,
      country,
      note: noteInput.value.trim(),
    };

    submitBtn.disabled = true;
    setStatus("提交中…", "");

    fetch(APPS_SCRIPT_URL, {
      method:  "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body:    JSON.stringify(payload),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (data.status === "ok") {
          setStatus("已记录 ✓", "ok");
          noteInput.value = "";   // 成功才清空备注；国家保留方便连续录入
          setTimeout(() => loadHistory(currentUrl, true), 800);
        } else {
          // 07号文档：失败时显示错误，不清空表单
          setStatus("提交失败：" + (data.message || "服务端错误，请重试"), "err");
        }
      })
      .catch((err) => {
        // 07号文档：网络异常，不清空表单，用户可直接重试
        setStatus("提交失败，请检查网络后重试", "err");
      })
      .finally(() => { submitBtn.disabled = false; });
  });
});

function setStatus(msg, cls) {
  statusMsg.textContent = msg;
  statusMsg.className   = cls;
}
