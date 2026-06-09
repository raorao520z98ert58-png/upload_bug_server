# Upload Bug

本地文件浏览器 — 通过浏览器管理本地文件夹中的文件，支持分类、搜索、批量重命名、白名单管理。

---

## 功能特性

- **多文件夹监控** — 同时监控多个本地文件夹，集中浏览
- **文件网格视图** — 缩略图（图片）/文件图标 + 名称 + 修改时间
- **分类管理** — 按扩展名或关键词自动归类，支持白名单
- **框选操作** — 鼠标框选多个文件，批量重命名
- **搜索过滤** — 实时文件名搜索
- **右键菜单** — 打开文件、重命名、移至分类
- **本地运行** — 无需联网，纯 Python 后端 + 原生 HTML/JS 前端

---

## 目录结构

```
upload-bug-server/
├── SKILL.md                          # OpenClaw Skill 描述文件
├── README.md                          # 本文件
├── scripts/                           # 服务器管理脚本
│   ├── start_server.py                # 启动服务器（自动检测端口 + 打开浏览器）
│   ├── stop_server.py                 # 关闭服务器
│   └── check_status.py                # 查询服务器状态
└── assets/
    └── upload_bug/                    # 服务器本体（可单独部署）
        ├── server.py                  # Python HTTP 服务器
        ├── server_backup.py           # server.py 的备份副本
        ├── config.json                # 配置文件（监控文件夹 + 自定义分类）
        └── public/                    # 前端静态资源
            ├── index.html             # 主页面
            ├── style.css              # 样式
            └── script.js              # 前端逻辑
```

---

## 快速开始

### 前提条件

- Python 3.8+
- Windows / macOS / Linux

### 方式一：一键启动（推荐，配合 OpenClaw 使用）

```bash
python scripts/start_server.py
```

脚本会自动：
1. 检测端口 3000 是否被占用
2. 在正确目录下启动 `server.py`
3. 打开浏览器访问 `http://localhost:3000`

### 方式二：手动启动

```bash
cd assets/upload_bug
python server.py
# 然后浏览器访问 http://localhost:3000
```

### 关闭服务器

```bash
python scripts/stop_server.py
```

---

## 配置文件

配置文件位于 `assets/upload_bug/config.json`，首次运行会自动创建。

### 字段说明

```json
{
  "folders": [
    "C:\\Users\\YourName\\Desktop\\回收站"
  ],
  "customCategories": [
    {
      "name": "图片",
      "method": "extension",
      "filters": { "extensions": ["png", "jpg", "gif"] },
      "whitelist": ["C:\\path\\to\\ exempted_file.png"]
    },
    {
      "name": "重要文件",
      "method": "keyword",
      "filters": { "keywords": ["合同", "账单"] },
      "whitelist": []
    }
  ]
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `folders` | string[] | 要监控的文件夹路径列表 |
| `customCategories` | object[] | 自定义分类规则 |
| `customCategories[].name` | string | 分类名称 |
| `customCategories[].method` | string | 匹配方式：`extension`（扩展名）或 `keyword`（关键词） |
| `customCategories[].filters.extensions` | string[] | 匹配扩展名（method=extension 时） |
| `customCategories[].filters.keywords` | string[] | 匹配关键词（method=keyword 时） |
| `customCategories[].whitelist` | string[] | 白名单路径，精确排除的文件 |

---

## API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/files` | 获取所有文件列表 |
| GET | `/api/files-by-category` | 按分类获取文件 |
| GET | `/api/folders` | 获取监控文件夹列表 |
| GET | `/api/categories` | 获取分类列表 |
| POST | `/api/folders` | 添加监控文件夹 |
| POST | `/api/categories` | 添加自定义分类 |
| POST | `/api/rename-file` | 重命名文件 |
| POST | `/api/batch-rename` | 批量重命名 |
| POST | `/api/move-to-category` | 移动文件至分类（添加到白名单） |
| POST | `/api/open-file` | 在资源管理器中打开文件 |
| DELETE | `/api/folders` | 移除监控文件夹 |

---

## 部署到其他电脑

整个 `upload-bug-server` 文件夹复制到目标机器的 `~/.qclaw/skills/` 下即可运行，脚本内使用相对路径，无需手动修改路径配置。

---

## License

MIT
