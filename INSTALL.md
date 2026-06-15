# IB线索记录插件 — 安装说明

## Apps Script 云端同步配置（管理员操作）

### 1. 更新代码

把 `Code.gs` 的内容复制到 Google Apps Script 项目中，保存并重新部署 Web App。

### 2. 配置飞书凭证

在 Apps Script 编辑器中打开「项目设置 → 脚本属性」，添加：

- `LARK_APP_ID`
- `LARK_APP_SECRET`

使用当前飞书应用的 app id / app secret。凭证只存在于 Apps Script 脚本属性中，不放进插件代码。

### 3. 创建路由配置 Tab

在 Apps Script 编辑器里手动运行一次：

```javascript
setupRoutingConfigTemplate()
```

它会在 Google Sheet 中创建「路由配置」Tab，并填入当前 8 位销售的 app_token / table_id。
后续新增或修改销售路由，直接改这个 Tab：

```text
提交人 | app_token | table_id
```

### 4. 设置重试触发器

在 Apps Script 编辑器中打开「触发器」，添加一个时间驱动触发器：

- 运行函数：`retryPending`
- 事件来源：时间驱动
- 间隔：每 5 分钟或每 10 分钟

这个触发器会自动重试 Sheet 中「同步状态」为 `待同步` 或 `待重试` 的记录。

### 5. Sheet 表头

`Sheet1` 建议使用以下表头顺序：

```text
时间戳 / 提交人 / 平台 / 客户链接 / 国家 / 备注 / 同步状态 / 标准化链接 / 客户名字 / 客户类型 / 错误信息
```

## Chrome 插件安装（每位销售操作一次）

1. 打开 Chrome，地址栏输入 `chrome://extensions` 并回车
2. 右上角打开「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择 `extension/` 文件夹
5. 如果 Apps Script Web App URL 变化，先更新 `extension/popup.js` 中的 `APPS_SCRIPT_URL`

### 首次使用

- 点击插件图标后会弹出姓名选择界面
- 从下拉列表选择自己的姓名，点「下一步」
- 确认界面核对姓名无误后，点「确认，这是我」

### 日常使用

1. 打开客户的社媒主页
2. 点击 Chrome 右上角的插件图标
3. 填写客户名字、客户类型、国家和备注
4. 点「提交记录」，看到「已记录 ✓」即成功
5. Apps Script 会实时写入对应销售的飞书表；失败时 Sheet 中该行会显示 `待重试` 和错误信息

## 旧 Win 本地同步脚本

`sync.py` 已由阶段九取代，不再作为正式运行链路的一部分。它保留在项目中，仅作为飞书 API 调试和回退参考。
