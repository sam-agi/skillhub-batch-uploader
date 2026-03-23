/**
 * SkillHub Batch Import - Convex Backend Functions
 * 
 * Copy this file to your SkillHub project's convex/ directory
 * and run `bunx convex dev` to deploy
 */

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { ActionCtx, MutationCtx } from "./_generated/server";
import { internalAction, internalMutation, internalQuery } from "./functions";
import { extractDigestFields } from "./lib/skillSearchDigest";

const BioSkillSpec = v.object({
  slug: v.string(),
  displayName: v.string(),
  summary: v.string(),
  version: v.string(),
  rawSkillMd: v.string(),
});

/**
 * Core function: Create skill and immediately create search digest
 */
async function createSkillAndDigest(
  ctx: MutationCtx,
  args: {
    slug: string;
    displayName: string;
    summary: string;
    version: string;
    rawSkillMd: string;
    storageId: string;
    adminUserId: string;
  }
): Promise<{ success: boolean; error?: string; skillId?: string }> {
  try {
    const now = Date.now();

    // Check if exists
    const existing = await ctx.db
      .query("skills")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();

    if (existing) {
      return { success: true, skillId: existing._id };
    }

    // Parse frontmatter
    const lines = args.rawSkillMd.split('\n');
    const frontmatter: Record<string, string> = {};
    let inFrontmatter = false;
    for (const line of lines) {
      if (line === '---') {
        inFrontmatter = !inFrontmatter;
        continue;
      }
      if (inFrontmatter && line.includes(':')) {
        const [key, ...valParts] = line.split(':');
        frontmatter[key.trim()] = valParts.join(':').trim();
      }
    }

    // Create version
    const versionId = await ctx.db.insert("skillVersions", {
      skillId: undefined as any,
      version: args.version,
      changelog: "- Initial release.",
      changelogSource: "auto",
      files: [{
        path: "SKILL.md",
        size: args.rawSkillMd.length,
        storageId: args.storageId as any,
        sha256: "imported_" + now,
        contentType: "text/markdown",
      }],
      parsed: { frontmatter, metadata: {} },
      createdBy: args.adminUserId as any,
      createdAt: now,
      sha256hash: "imported_" + now,
    });

    // Create skill with latestVersionId
    const skillId = await ctx.db.insert("skills", {
      slug: args.slug,
      displayName: args.displayName,
      summary: args.summary,
      ownerUserId: args.adminUserId as any,
      createdAt: now,
      updatedAt: now,
      latestVersionId: versionId,
      tags: { latest: versionId },
      badges: {},
      stats: {
        versions: 1,
        installsCurrent: 0,
        installsAllTime: 0,
        downloads: 0,
        stars: 0,
        comments: 0,
      },
    });

    // Update version with skillId
    await ctx.db.patch(versionId, { skillId: skillId as any });

    // Create skillSearchDigest immediately
    const skill = await ctx.db.get(skillId);
    if (skill) {
      const owner = await ctx.db.get(skill.ownerUserId);
      const isOwnerVisible = owner && !owner.deletedAt && !owner.deactivatedAt;
      
      await ctx.db.insert("skillSearchDigest", {
        ...extractDigestFields(skill),
        skillId: skillId,
        isSuspicious: skill.isSuspicious,
        ownerHandle: isOwnerVisible ? (owner?.handle ?? "") : "",
        ownerName: isOwnerVisible ? owner?.name : undefined,
        ownerDisplayName: isOwnerVisible ? owner?.displayName : undefined,
        ownerImage: isOwnerVisible ? (owner?.image ?? undefined) : undefined,
      });
    }

    return { success: true, skillId };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMsg };
  }
}

/**
 * Import single skill with storage
 */
export const importWithStorageId = internalMutation({
  args: {
    slug: v.string(),
    displayName: v.string(),
    summary: v.string(),
    version: v.string(),
    rawSkillMd: v.string(),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const users = await ctx.db.query("users").take(1);
    const adminUser = users[0];

    if (!adminUser) {
      return { success: false, error: "No user found" };
    }

    const result = await createSkillAndDigest(ctx, {
      ...args,
      adminUserId: adminUser._id,
    });

    return { success: result.success, error: result.error };
  },
});

/**
 * Import single skill (Action)
 */
export const importSingleSkill = internalAction({
  args: { spec: BioSkillSpec },
  handler: async (ctx: ActionCtx, args) => {
    try {
      const { spec } = args;
      const blob = new Blob([spec.rawSkillMd], { type: "text/markdown" });
      const storageId = await ctx.storage.store(blob);

      return await ctx.runMutation(internal.batchImport.importWithStorageId, {
        slug: spec.slug,
        displayName: spec.displayName,
        summary: spec.summary,
        version: spec.version,
        rawSkillMd: spec.rawSkillMd,
        storageId,
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      return { success: false, error: errorMsg };
    }
  },
});

/**
 * Import batch skills
 */
export const importBatchSkills = internalAction({
  args: { specs: v.array(BioSkillSpec) },
  handler: async (ctx: ActionCtx, args) => {
    const errors: string[] = [];
    let imported = 0;

    for (const spec of args.specs) {
      try {
        const blob = new Blob([spec.rawSkillMd], { type: "text/markdown" });
        const storageId = await ctx.storage.store(blob);

        const result = await ctx.runMutation(internal.batchImport.importWithStorageId, {
          slug: spec.slug,
          displayName: spec.displayName,
          summary: spec.summary,
          version: spec.version,
          rawSkillMd: spec.rawSkillMd,
          storageId,
        });

        if (result.success) {
          imported++;
        } else {
          errors.push(`${spec.slug}: ${result.error}`);
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        errors.push(`${spec.slug}: ${errorMsg}`);
      }
    }

    return { success: errors.length === 0, imported, errors };
  },
});

/**
 * Backfill missing digests
 */
export const backfillMissingDigests = internalMutation({
  args: {},
  handler: async (ctx) => {
    const skills = await ctx.db.query("skills").take(2000);
    let created = 0;
    let skipped = 0;
    
    for (const skill of skills) {
      const existing = await ctx.db
        .query("skillSearchDigest")
        .withIndex("by_skill", (q) => q.eq("skillId", skill._id))
        .unique();
      
      if (existing) {
        skipped++;
        continue;
      }
      
      const owner = await ctx.db.get(skill.ownerUserId);
      const isOwnerVisible = owner && !owner.deletedAt && !owner.deactivatedAt;
      
      await ctx.db.insert("skillSearchDigest", {
        ...extractDigestFields(skill),
        skillId: skill._id,
        isSuspicious: skill.isSuspicious,
        ownerHandle: isOwnerVisible ? (owner?.handle ?? "") : "",
        ownerName: isOwnerVisible ? owner?.name : undefined,
        ownerDisplayName: isOwnerVisible ? owner?.displayName : undefined,
        ownerImage: isOwnerVisible ? (owner?.image ?? undefined) : undefined,
      });
      
      created++;
    }
    
    return { created, skipped, total: skills.length };
  },
});

/**
 * Get digest count
 */
export const getDigestCount = internalQuery({
  args: {},
  handler: async (ctx) => {
    const digests = await ctx.db.query("skillSearchDigest").take(2000);
    return {
      total: digests.length,
      active: digests.filter(d => !d.softDeletedAt).length,
    };
  },
});

/**
 * Get all slugs
 */
export const getAllSlugsInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const skills = await ctx.db.query("skills").take(2000);
    return {
      count: skills.length,
      slugs: skills.map(s => s.slug).sort(),
    };
  },
});
