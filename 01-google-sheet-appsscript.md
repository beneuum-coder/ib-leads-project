# 01 — Google Sheet + Apps Script（数据中转层）

> 开始前请先读 00-overview.md（项目背景）和 PROGRESS.md（当前进度）。

## 本阶段目标

搭建一个 Google Sheet 作为线索的临时落地表，并通过 Apps Script 部署一个 Web App，
对外提供三个能力：接收新线索（写入）、拉取待同步线索（读取）、标记已同步（更新）。

## Google Sheet 结构

新建 Sheet1，第一行为表头，列如下：

| 列名 | 说明 |
|---|---|
| 时间戳 | 写入时自动生成（ISO时间） |
| 提交人 | 来自插件 |
| 平台 | instagram / facebook / linkedin / other |
| 客户链接 | 当前页面URL |
| 国家 | 销售手填 |
| 备注 | 销售手填 |
| 同步状态 | 待同步 / 已同步 |

## 需要实现的三个接口

### 1. doPost — 接收新线索
- 解析 `e.postData.contents`（JSON字符串），字段：`submitter, platform, url, country, note`
- 追加一行到 Sheet1，时间戳=当前时间，同步状态="待同步"
- 返回 `{ "status": "ok" }`

### 2. doGet — 拉取待同步数据
- 当 `e.parameter.action === "getPending"`：
  - 遍历 Sheet1，筛选「同步状态」="待同步"的行
  - 返回 JSON 数组，每条包含所有字段 + 该行的行号（用于标记）

### 3. doPost — 标记已同步
- 当请求体 `action === "markSynced"`：
  - 接收 `rowIndexes: [int]`
  - 将对应行「同步状态」改为"已同步"
  - 返回 `{ "status": "ok", "updated": N }`

> 注意：1和3都是 doPost，需要在函数内部根据 `action` 字段区分逻辑分支。

## 部署设置（关键，不要漏）

- 部署类型：Web 应用
- 执行身份：**我**
- 具有访问权限的用户：**任何人**
- 每次改代码后，需在「管理部署」中创建新版本，否则线上URL运行的还是旧代码

## 完成标准

- [ ] 用 Postman/curl 测试 `doPost`（写入），Sheet1 出现新行，同步状态="待同步"
- [ ] 用 curl 测试 `doGet?action=getPending`，返回该行的JSON
- [ ] 用 curl 测试 `markSynced`，对应行同步状态变为"已同步"，再次 `getPending` 不再返回该行

## 完成后

在 PROGRESS.md 中：
- 勾选「阶段一」
- 填入 `APPS_SCRIPT_URL`
- 在"当前状态/下一步"写明：阶段一已完成，URL已生成，下一步进入阶段二
