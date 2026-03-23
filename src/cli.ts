#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import * as path from 'path';
import * as fs from 'fs';
import { BatchUploader, parseSkill } from './uploader';

const program = new Command();

program
  .name('skillhub-uploader')
  .description('Batch upload skills to SkillHub')
  .version('1.0.0');

program
  .command('upload <skill-dir>')
  .description('Upload a single skill')
  .option('-p, --skillhub-path <path>', 'SkillHub project path', process.env.SKILLHUB_PATH || '.')
  .action(async (skillDir, options) => {
    const spinner = ora('Uploading skill...').start();
    
    try {
      const uploader = new BatchUploader({ skillhubPath: options.skillhubPath });
      const result = await uploader.upload(path.resolve(skillDir));
      
      if (result.success) {
        spinner.succeed(chalk.green(`Uploaded: ${result.slug}`));
      } else {
        spinner.fail(chalk.red(`Failed: ${result.error}`));
        process.exit(1);
      }
    } catch (error) {
      spinner.fail(chalk.red(`Error: ${error}`));
      process.exit(1);
    }
  });

program
  .command('batch <directory>')
  .description('Batch upload all skills in directory')
  .option('-p, --skillhub-path <path>', 'SkillHub project path', process.env.SKILLHUB_PATH || '.')
  .option('-d, --delay <ms>', 'Delay between uploads (ms)', '300')
  .option('--dry-run', 'Show what would be uploaded without actually uploading')
  .action(async (directory, options) => {
    const dir = path.resolve(directory);
    
    if (!fs.existsSync(dir)) {
      console.error(chalk.red(`Directory not found: ${dir}`));
      process.exit(1);
    }

    // 扫描 skills
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const skillDirs = entries
      .filter(e => e.isDirectory())
      .map(e => path.join(dir, e.name))
      .filter(d => fs.existsSync(path.join(d, 'SKILL.md')));

    console.log(chalk.blue(`Found ${skillDirs.length} skills to upload\n`));

    if (skillDirs.length === 0) {
      console.log(chalk.yellow('No skills found. Make sure each skill has a SKILL.md file.'));
      return;
    }

    if (options.dryRun) {
      console.log(chalk.gray('Dry run mode - would upload:'));
      for (const skillDir of skillDirs) {
        const spec = parseSkill(skillDir);
        if (spec) {
          console.log(`  - ${chalk.cyan(spec.slug)}: ${spec.displayName}`);
        }
      }
      return;
    }

    // 创建进度条
    let spinner: ora.Ora | null = null;
    
    try {
      const uploader = new BatchUploader({
        skillhubPath: options.skillhubPath,
        delay: parseInt(options.delay),
      });

      const result = await uploader.batchUpload(dir, {
        onProgress: (current, total, success, failed) => {
          if (spinner) {
            spinner.text = `Uploading... ${current}/${total} (✅ ${success}, ❌ ${failed})`;
          } else {
            spinner = ora(`Uploading... ${current}/${total}`).start();
          }
        },
        onSkillComplete: (slug, success, error) => {
          if (!success && error) {
            console.log(chalk.red(`  ✗ ${slug}: ${error}`));
          }
        },
      });

      if (spinner) {
        spinner.succeed(chalk.green(`Completed! ${result.success}/${result.total} uploaded successfully`));
      }

      if (result.failed > 0) {
        console.log(chalk.yellow(`\n${result.failed} skills failed:`));
        for (const err of result.errors.slice(0, 10)) {
          console.log(chalk.red(`  - ${err.slug}: ${err.error.slice(0, 100)}`));
        }
        if (result.errors.length > 10) {
          console.log(chalk.gray(`  ... and ${result.errors.length - 10} more`));
        }
      }
    } catch (error) {
      if (spinner) spinner.fail(chalk.red(`Error: ${error}`));
      else console.error(chalk.red(`Error: ${error}`));
      process.exit(1);
    }
  });

program
  .command('status')
  .description('Check SkillHub status')
  .option('-p, --skillhub-path <path>', 'SkillHub project path', process.env.SKILLHUB_PATH || '.')
  .action((options) => {
    try {
      const uploader = new BatchUploader({ skillhubPath: options.skillhubPath });
      const status = uploader.getStatus();
      
      console.log(chalk.blue('SkillHub Status:'));
      console.log(`  Public Skills: ${chalk.green(status.skills)}`);
      console.log(`  Search Digests: ${chalk.green(status.digests)}`);
      
      if (status.skills !== status.digests) {
        console.log(chalk.yellow('\n⚠️  Mismatch detected! Run: skillhub-uploader backfill-digests'));
      }
    } catch (error) {
      console.error(chalk.red(`Error: ${error}`));
      process.exit(1);
    }
  });

program
  .command('backfill-digests')
  .description('Backfill missing search digests')
  .option('-p, --skillhub-path <path>', 'SkillHub project path', process.env.SKILLHUB_PATH || '.')
  .action((options) => {
    const spinner = ora('Backfilling digests...').start();
    
    try {
      const uploader = new BatchUploader({ skillhubPath: options.skillhubPath });
      const result = uploader.backfillDigests();
      
      spinner.succeed(chalk.green(`Backfill complete! Created: ${result.created}, Skipped: ${result.skipped}`));
    } catch (error) {
      spinner.fail(chalk.red(`Error: ${error}`));
      process.exit(1);
    }
  });

program
  .command('parse <skill-dir>')
  .description('Parse and display skill info without uploading')
  .action((skillDir) => {
    const spec = parseSkill(path.resolve(skillDir));
    
    if (!spec) {
      console.error(chalk.red('SKILL.md not found'));
      process.exit(1);
    }

    console.log(chalk.blue('Skill Info:'));
    console.log(`  Slug: ${chalk.cyan(spec.slug)}`);
    console.log(`  Name: ${spec.displayName}`);
    console.log(`  Version: ${spec.version}`);
    console.log(`  Summary: ${spec.summary.slice(0, 100)}${spec.summary.length > 100 ? '...' : ''}`);
    console.log(`  Size: ${spec.rawSkillMd.length} bytes`);
  });

program.parse();
