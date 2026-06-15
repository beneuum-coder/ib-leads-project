# 02 — Chrome 插件（Manifest V3）

> 开始前请先读 00-overview.md（项目背景）和 PROGRESS.md（确认阶段一的 APPS_SCRIPT_URL 已生成）。

## 本阶段目标

开发一个 Chrome 扩展：点击图标后自动获取当前页面URL，销售手填国家和备注，提交后
POST 到阶段一部署的 Apps Script Web App。

## 文件结构

```
extension/
├── manifest.json
├── popup.html
├── popup.js
└── icons/（可选）
```

## manifest.json 关键配置

- `manifest_version: 3`
- `permissions: ["activeTab", "storage"]`
- `host_permissions`: 包含 `https://script.google.com/*`
- `action.default_popup: "popup.html"`

## popup 界面字段

- **客户链接**：通过 `chrome.tabs.query({active:true, currentWindow:true})` 自动获取当前URL，
  填入输入框（允许编辑）
- **平台**：从URL域名自动解析（instagram.com→Instagram，facebook.com→Facebook，
  linkedin.com→LinkedIn，其余→Other），显示但允许修改
- **国家**：文本输入框，手填
- **备注**：多行文本框，手填
- **提交按钮**

## 提交逻辑

```
fetch(APPS_SCRIPT_URL, {
  method: "POST",
  headers: { "Content-Type": "text/plain;charset=utf-8" },
  body: JSON.stringify({ submitter, platform, url, country, note })
})
```

> 关键点：必须用 `text/plain;charset=utf-8`，不要用 `application/json`，
> 否则会触发 CORS 预检请求，Apps Script Web App 默认不处理预检会导致请求失败。
> Apps Script端依然按JSON解析 `e.postData.contents` 即可。

提交成功后给出简短提示（如"已记录 ✓"），可清空表单或关闭弹窗。

## 首次使用配置

- 打开插件时，检查 `chrome.storage.local` 是否存在 `submitterName`
- 不存在则弹出输入框「请输入你的姓名/工号（仅需一次）」，存入 `chrome.storage.local`
- 之后每次提交自动带上该值作为 `submitter`
- 可在popup留一个小入口"修改提交人信息"，便于纠错

## APPS_SCRIPT_URL 的来源

从 PROGRESS.md 中读取阶段一已部署的 URL，硬编码到 popup.js 中作为常量。

## 完成标准

- [ ] 在 chrome://extensions 用"加载已解压的扩展程序"加载，无报错
- [ ] 打开任意网页（如instagram.com某主页），点击插件，URL自动填入正确
- [ ] 填写国家/备注后提交，Google Sheet（阶段一的Sheet1）出现对应新行，字段全部正确
- [ ] 首次使用时弹出姓名输入，提交后该姓名出现在Sheet的"提交人"列

## 完成后

在 PROGRESS.md 中：
- 勾选「阶段二」
- 在"当前状态/下一步"写明：插件已可用并验证写入成功，下一步进入阶段三
