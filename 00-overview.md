# 00-项目总览（共享背景，每次任务都应先读这份，再读对应阶段文件）

## 一句话说明

销售在社媒页面点击 Chrome 插件，自动获取当前页面链接 + 手填信息 → POST给 Google Apps Script
→ Apps Script 写入 Google Sheet（原始日志）的同时，**直接调用飞书API**写入对应销售的
意向客户表，全程在Google云端完成，不依赖任何本地机器在线。

## 数据模型（重要，分两层理解）

**Google Sheet层（中转/原始日志）：一行 = 一次跟进事件。**
同一客户链接可以、且应该出现多次记录，这一层不变——它的作用是给插件提供
"历史跟进"查询（05号文档），完整保留每次提交的原始记录。

**飞书Bitable层（最终落地）：一行 = 一个客户。**
多次跟进的内容汇总写入【记录】字段（追加式，每条带日期前缀）。
Apps Script负责把"一行一跟进"的提交，实时转换为飞书的"一行一客户+记录汇总"，
具体逻辑见 09-appsscript-direct-sync.md。

主管查看某客户的完整跟进历史，直接看该客户那一行的【记录】字段即可。

## 架构图

```
[Chrome插件] --POST写入/GET历史--> [Google Apps Script Web App]
                                        │
                                        ├──写入──> [Google Sheet]（原始日志 + 路由配置Tab）
                                        │
                                        └──UrlFetchApp直接调用──> [飞书Bitable API]
                                                                  （按提交人路由到对应销售的表）

[Apps Script 时间驱动触发器]（云端自带，每5-10分钟）
        └──扫描"待重试"记录，重新调用飞书API──> [飞书Bitable API]
```

> 注意：此架构不再需要"Win本地同步脚本"。03、06、08号文档中"Win本地脚本"相关部分
> 已被09号文档取代，详见09号文档开头的对照说明。

## 全局配置项（部署后回填到 PROGRESS.md）

- `APPS_SCRIPT_URL`：Apps Script Web App 部署后的固定URL
- 飞书写入目标：**每位销售有独立的意向客户表**，路由配置存放在Google Sheet的
  「路由配置」Tab中（提交人/app_token/table_id），详见 09-appsscript-direct-sync.md
- 飞书 app_id / app_secret：存放在 Apps Script 的「脚本属性」中（Ben的Google账号下，
  只有脚本编辑者可见），不在Win本地，也不在插件代码里

## 安全边界（简）

- 插件不持有任何凭证，只硬编码 `APPS_SCRIPT_URL`
- Apps Script Web App对外暴露的接口功能单一（写入/查询历史），飞书凭证存放在
  脚本属性中，不暴露给Web App的调用者（即插件/团队成员）
- 飞书凭证只有Ben的Google账号下能查看/修改

## 数据字段（贯穿全流程）

`submitter`（提交人）, `platform`（平台）, `url`（客户链接）, `customerName`（客户名字）,
`customerType`（客户类型）, `country`（国家）, `note`（备注），
此外 Google Sheet 端额外有 `时间戳`、`标准化链接`、`同步状态`（待同步/已同步/待重试）
和 `错误信息`。
