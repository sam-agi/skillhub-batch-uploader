# SkillHub Batch Uploader

批量上传 skills 到 SkillHub 的 CLI 工具。

## 特性

- 🚀 批量上传大量 skills
- 🔍 自动创建搜索索引（skillSearchDigest）
- 📊 实时进度显示
- 🔄 断点续传（跳过已存在）
- 💾 支持大文件（使用临时文件避免命令行过长）

## 安装

```bash
# Clone 仓库
git clone https://github.com/yourusername/skillhub-batch-uploader.git
cd skillhub-batch-uploader

# 安装依赖
npm install

# 或 yarn
yarn install

# 或 pnpm
pnpm install
```

## 配置

### 1. Convex 后端配置

将 `convex/` 目录下的函数复制到你的 SkillHub 项目中：

```bash
# 复制到你的 SkillHub 项目
cp convex/batchImport.ts /path/to/your/skillhub/convex/
```

然后部署：

```bash
cd /path/to/your/skillhub
bunx convex dev
```

### 2. CLI 配置

在项目根目录创建 `.env` 文件：

```env
# SkillHub 项目路径（用于调用 convex 命令）
SKILLHUB_PATH=/path/to/your/skillhub

# 可选：API Token（如使用 API 方式）
# SKILLHUB_TOKEN=your_token_here
```

## 使用方法

### 命令行使用

```bash
# 单个 skill 目录
npx skillhub-uploader upload ./my-skill

# 批量上传整个目录
npx skillhub-uploader batch ./skills-directory

# 带选项
npx skillhub-uploader batch ./skills \
  --skillhub-path /path/to/skillhub \
  --delay 500 \
  --concurrency 5
```

### 编程方式使用

```typescript
import { BatchUploader } from 'skillhub-batch-uploader';

const uploader = new BatchUploader({
  skillhubPath: '/path/to/your/skillhub',
  delay: 300,        // 请求间隔（ms）
  concurrency: 5,    // 并发数
});

// 批量上传
await uploader.batchUpload('./skills-directory', {
  onProgress: (current, total, success, failed) => {
    console.log(`Progress: ${current}/${total} (✅ ${success}, ❌ ${failed})`);
  },
});
```

### 目录结构要求

```
skills-directory/
├── skill-a/
│   └── SKILL.md       # 必需
├── skill-b/
│   └── SKILL.md
└── ...
```

SKILL.md 格式：

```markdown
---
name: my-skill-name
description: Skill description here
version: 1.0.0
---

# Skill Content

Your skill documentation here...
```

## API 参考

### `BatchUploader`

#### 构造函数选项

| 选项 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `skillhubPath` | `string` | - | SkillHub 项目路径 |
| `delay` | `number` | `300` | 请求间隔（毫秒） |
| `concurrency` | `number` | `1` | 并发数 |

#### 方法

##### `upload(skillPath: string): Promise<UploadResult>`

上传单个 skill。

##### `batchUpload(directory: string, options?: BatchOptions): Promise<BatchResult>`

批量上传目录下的所有 skills。

## 故障排除

### Skills 上传后无法搜索

运行 backfill 命令：

```bash
npx skillhub-uploader backfill-digests
```

### 检查上传状态

```bash
npx skillhub-uploader status
```

## 许可证

MIT
