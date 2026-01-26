import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const create = mutation({
    args: {
        name: v.string(),
        color: v.string(),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        return await ctx.db.insert("tags", {
            userId: identity.subject,
            ...args,
            createdAt: Date.now(),
        });
    },
});

export const list = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        return await ctx.db
            .query("tags")
            .withIndex("by_userId", q => q.eq("userId", identity.subject))
            .collect();
    },
});

export const addToTask = mutation({
    args: {
        taskId: v.id("tasks"),
        tagId: v.id("tags"),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        // Verify tag ownership
        const tag = await ctx.db.get(args.tagId);
        if (!tag || tag.userId !== identity.subject) {
            throw new Error("Tag not found or unauthorized");
        }

        // Check if already linked
        const existing = await ctx.db
            .query("task_tags")
            .filter(q => q.and(
                q.eq(q.field("taskId"), args.taskId),
                q.eq(q.field("tagId"), args.tagId)
            ))
            .first();

        if (!existing) {
            return await ctx.db.insert("task_tags", {
                taskId: args.taskId,
                tagId: args.tagId,
            });
        }
    },
});

export const removeFromTask = mutation({
    args: {
        taskId: v.id("tasks"),
        tagId: v.id("tags"),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const relation = await ctx.db
            .query("task_tags")
            .filter(q => q.and(
                q.eq(q.field("taskId"), args.taskId),
                q.eq(q.field("tagId"), args.tagId)
            ))
            .first();

        if (relation) {
            await ctx.db.delete(relation._id);
        }
    },
});

export const update = mutation({
    args: {
        tagId: v.id("tags"),
        name: v.optional(v.string()),
        color: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const tag = await ctx.db.get(args.tagId);
        if (!tag || tag.userId !== identity.subject) {
            throw new Error("Tag not found or unauthorized");
        }

        const { tagId, ...updates } = args;
        await ctx.db.patch(args.tagId, updates);
    },
});

export const remove = mutation({
    args: { tagId: v.id("tags") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const tag = await ctx.db.get(args.tagId);
        if (!tag || tag.userId !== identity.subject) {
            throw new Error("Tag not found or unauthorized");
        }

        // Remove tag from all tasks
        const taskTags = await ctx.db
            .query("task_tags")
            .withIndex("by_tag", q => q.eq("tagId", args.tagId))
            .collect();

        for (const tt of taskTags) {
            await ctx.db.delete(tt._id);
        }

        await ctx.db.delete(args.tagId);
    },
});
