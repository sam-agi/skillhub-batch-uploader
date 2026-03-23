# Quick Start Guide

## 1. 安装 CLI

```bash
npm install -g skillhub-batch-uploader
```

## 2. 配置环境变量

```bash
export SKILLHUB_PATH=/path/to/your/skillhub
```

## 3. 准备 Skills

确保你的 skills 目录结构如下：

```
my-skills/
├── skill-1/
│   └── SKILL.md
├── skill-2/
│   └── SKILL.md
└── ...
```

每个 SKILL.md 需要包含 frontmatter：

```markdown
---
name: my-skill
description: Description of this skill
version: 1.0.0
---

# Content here
```

## 4. 一键上传

```bash
# 查看将要上传的内容
skillhub-uploader batch ./my-skills --dry-run

# 实际上传
skillhub-uploader batch ./my-skills

# 查看进度
skillhub-uploader status
```

## 5. 故障排除

如果 skills 上传后无法搜索：

```bash
# 修复缺失的搜索索引
skillhub-uploader backfill-digests
```

## 完整示例

```bash
# 1. 克隆 skillhub
git clone https://github.com/yourname/skillhub.git
cd skillhub

# 2. 部署 convex 函数
cp /path/to/batchImport.ts convex/
bunx convex dev

# 3. 上传 skills
export SKILLHUB_PATH=$(pwd)
skillhub-uploader batch ~/my-awesome-skills

# 4. 验证
skillhub-uploader status
```

## API 使用

```typescript
import { BatchUploader } from 'skillhub-batch-uploader';

const uploader = new BatchUploader({
  skillhubPath: '/path/to/skillhub',
  delay: 300,
});

await uploader.batchUpload('./skills', {
  onProgress: (current, total, success, failed) => {
    console.log(`${current}/${total}`);
  },
});
```
