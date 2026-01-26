import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

// Workspace CRUD operations
export const create = mutation({
    args: {
        name: v.string(),
        description: v.optional(v.string()),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        return await ctx.db.insert("workspaces", {
            userId: identity.subject,
            ...args,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const list = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        return await ctx.db
            .query("workspaces")
            .withIndex("by_userId", q => q.eq("userId", identity.subject))
            .order("desc")
            .collect();
    },
});

export const get = query({
    args: { workspaceId: v.id("workspaces") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const workspace = await ctx.db.get(args.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Workspace not found");
        }
        return workspace;
    },
});

export const update = mutation({
    args: {
        workspaceId: v.id("workspaces"),
        name: v.optional(v.string()),
        description: v.optional(v.string()),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const workspace = await ctx.db.get(args.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Workspace not found");
        }

        const { workspaceId, ...updates } = args;
        await ctx.db.patch(args.workspaceId, {
            ...updates,
            updatedAt: Date.now(),
        });
    },
});

export const remove = mutation({
    args: { workspaceId: v.id("workspaces") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const workspace = await ctx.db.get(args.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Workspace not found");
        }

        // Cascade delete all projects in workspace
        const projects = await ctx.db
            .query("projects")
            .withIndex("by_workspace", q => q.eq("workspaceId", args.workspaceId))
            .collect();

        for (const project of projects) {
            // Delete all milestones, tasks, etc.
            const milestones = await ctx.db
                .query("milestones")
                .withIndex("by_project", q => q.eq("projectId", project._id))
                .collect();

            for (const milestone of milestones) {
                const tasks = await ctx.db
                    .query("tasks")
                    .withIndex("by_milestone", q => q.eq("milestoneId", milestone._id))
                    .collect();

                for (const task of tasks) {
                    // Delete subtasks
                    const subtasks = await ctx.db
                        .query("tasks")
                        .withIndex("by_parent", q => q.eq("parentTaskId", task._id))
                        .collect();

                    for (const subtask of subtasks) {
                        // Delete task dependencies
                        const deps = await ctx.db
                            .query("task_dependencies")
                            .withIndex("by_task", q => q.eq("taskId", subtask._id))
                            .collect();
                        for (const dep of deps) await ctx.db.delete(dep._id);

                        await ctx.db.delete(subtask._id);
                    }

                    // Delete task tags
                    const taskTags = await ctx.db
                        .query("task_tags")
                        .withIndex("by_task", q => q.eq("taskId", task._id))
                        .collect();
                    for (const tt of taskTags) await ctx.db.delete(tt._id);

                    // Delete task dependencies
                    const taskDeps = await ctx.db
                        .query("task_dependencies")
                        .withIndex("by_task", q => q.eq("taskId", task._id))
                        .collect();
                    for (const dep of taskDeps) await ctx.db.delete(dep._id);

                    await ctx.db.delete(task._id);
                }

                await ctx.db.delete(milestone._id);
            }

            await ctx.db.delete(project._id);
        }

        await ctx.db.delete(args.workspaceId);
    },
});
