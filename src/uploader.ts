import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export interface UploadOptions {
  skillhubPath: string;
  delay?: number;
}

export interface BatchOptions extends UploadOptions {
  concurrency?: number;
  onProgress?: (current: number, total: number, success: number, failed: number) => void;
  onSkillComplete?: (slug: string, success: boolean, error?: string) => void;
}

export interface UploadResult {
  success: boolean;
  slug: string;
  error?: string;
}

export interface BatchResult {
  total: number;
  success: number;
  failed: number;
  errors: Array<{ slug: string; error: string }>;
}

export interface SkillSpec {
  slug: string;
  displayName: string;
  summary: string;
  version: string;
  rawSkillMd: string;
}

/**
 * 从 skill 目录解析信息
 */
export function parseSkill(skillDir: string): SkillSpec | null {
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  
  if (!fs.existsSync(skillMdPath)) {
    return null;
  }
  
  const rawSkillMd = fs.readFileSync(skillMdPath, 'utf-8');
  const dirName = path.basename(skillDir);
  const slug = dirName.toLowerCase().replace(/[_\s]+/g, '-');
  
  // 解析 frontmatter
  let name = dirName;
  let description = '';
  let version = '1.0.0';
  
  let inFrontmatter = false;
  for (const line of rawSkillMd.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '---') {
      inFrontmatter = !inFrontmatter;
      continue;
    }
    if (inFrontmatter) {
      if (line.startsWith('name:')) {
        name = line.split(':').slice(1).join(':').trim();
      } else if (line.startsWith('description:')) {
        description = line.split(':').slice(1).join(':').trim().slice(0, 200);
      } else if (line.startsWith('version:')) {
        version = line.split(':').slice(1).join(':').trim();
      }
    }
  }
  
  return {
    slug,
    displayName: name,
    summary: description,
    version,
    rawSkillMd,
  };
}

/**
 * 批量上传器
 */
export class BatchUploader {
  private skillhubPath: string;
  private delay: number;

  constructor(options: UploadOptions) {
    this.skillhubPath = options.skillhubPath;
    this.delay = options.delay || 300;
    
    // 验证路径
    if (!fs.existsSync(this.skillhubPath)) {
      throw new Error(`SkillHub path does not exist: ${this.skillhubPath}`);
    }
  }

  /**
   * 上传单个 skill
   */
  async upload(skillPath: string): Promise<UploadResult> {
    const spec = parseSkill(skillPath);
    
    if (!spec) {
      return {
        success: false,
        slug: path.basename(skillPath),
        error: 'SKILL.md not found',
      };
    }

    try {
      // 使用临时文件传递参数
      const tmpFile = path.join(os.tmpdir(), `skill-upload-${Date.now()}.json`);
      fs.writeFileSync(tmpFile, JSON.stringify({ spec }));

      const result = execSync(
        `bunx convex run bioSkillsImport:importSingleSkill --input "${tmpFile}"`,
        {
          cwd: this.skillhubPath,
          encoding: 'utf-8',
          stdio: 'pipe',
        }
      );

      // 清理临时文件
      fs.unlinkSync(tmpFile);

      const success = result.includes('"success":true');
      
      return {
        success,
        slug: spec.slug,
        error: success ? undefined : result,
      };
    } catch (error) {
      return {
        success: false,
        slug: spec.slug,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 批量上传目录
   */
  async batchUpload(directory: string, options?: BatchOptions): Promise<BatchResult> {
    // 获取所有 skill 目录
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    const skillDirs = entries
      .filter(e => e.isDirectory())
      .map(e => path.join(directory, e.name))
      .filter(d => fs.existsSync(path.join(d, 'SKILL.md')));

    const total = skillDirs.length;
    let success = 0;
    let failed = 0;
    const errors: Array<{ slug: string; error: string }> = [];

    for (let i = 0; i < skillDirs.length; i++) {
      const skillDir = skillDirs[i];
      const spec = parseSkill(skillDir);
      
      if (!spec) {
        failed++;
        continue;
      }

      const result = await this.upload(skillDir);
      
      if (result.success) {
        success++;
      } else {
        failed++;
        if (result.error) {
          errors.push({ slug: result.slug, error: result.error });
        }
      }

      // 回调
      options?.onProgress?.(i + 1, total, success, failed);
      options?.onSkillComplete?.(result.slug, result.success, result.error);

      // 延迟
      if (i < skillDirs.length - 1 && this.delay > 0) {
        await sleep(this.delay);
      }
    }

    return { total, success, failed, errors };
  }

  /**
   * 检查服务器状态
   */
  getStatus(): { skills: number; digests: number } {
    try {
      // 获取 skills 数量
      const skillsResult = execSync(
        'bunx convex run skills:countPublicSkills',
        {
          cwd: this.skillhubPath,
          encoding: 'utf-8',
          stdio: 'pipe',
        }
      );
      const skillsMatch = skillsResult.match(/(\d+)/);
      const skills = skillsMatch ? parseInt(skillsMatch[1]) : 0;

      // 获取 digests 数量
      const digestsResult = execSync(
        'bunx convex run bioSkillsImport:getDigestCount',
        {
          cwd: this.skillhubPath,
          encoding: 'utf-8',
          stdio: 'pipe',
        }
      );
      const digestsMatch = digestsResult.match(/"active":(\d+)/);
      const digests = digestsMatch ? parseInt(digestsMatch[1]) : 0;

      return { skills, digests };
    } catch {
      return { skills: 0, digests: 0 };
    }
  }

  /**
   * Backfill 缺失的 digests
   */
  backfillDigests(): { created: number; skipped: number } {
    try {
      const result = execSync(
        'bunx convex run bioSkillsImport:backfillMissingDigests',
        {
          cwd: this.skillhubPath,
          encoding: 'utf-8',
          stdio: 'pipe',
        }
      );
      
      const createdMatch = result.match(/"created":(\d+)/);
      const skippedMatch = result.match(/"skipped":(\d+)/);
      
      return {
        created: createdMatch ? parseInt(createdMatch[1]) : 0,
        skipped: skippedMatch ? parseInt(skippedMatch[1]) : 0,
      };
    } catch (error) {
      throw new Error(`Backfill failed: ${error}`);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
