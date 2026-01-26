import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const create = mutation({
    args: {
        workspaceId: v.id("workspaces"),
        name: v.string(),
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

        return await ctx.db.insert("projects", {
            ...args,
            status: "active",
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const list = query({
    args: { workspaceId: v.id("workspaces") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        // Verify workspace ownership
        const workspace = await ctx.db.get(args.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            return [];
        }

        return await ctx.db
            .query("projects")
            .withIndex("by_workspace", q => q.eq("workspaceId", args.workspaceId))
            .collect();
    },
});

export const listAll = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        // Get all user's workspaces
        const workspaces = await ctx.db
            .query("workspaces")
            .withIndex("by_userId", q => q.eq("userId", identity.subject))
            .collect();

        // Get all projects for those workspaces
        const projectPromises = workspaces.map(ws =>
            ctx.db
                .query("projects")
                .withIndex("by_workspace", q => q.eq("workspaceId", ws._id))
                .collect()
        );

        const projectArrays = await Promise.all(projectPromises);
        return projectArrays.flat();
    },
});

export const get = query({
    args: { projectId: v.id("projects") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const project = await ctx.db.get(args.projectId);
        if (!project) throw new Error("Project not found");

        // Verify ownership through workspace
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        return project;
    },
});

export const update = mutation({
    args: {
        projectId: v.id("projects"),
        name: v.optional(v.string()),
        description: v.optional(v.string()),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const project = await ctx.db.get(args.projectId);
        if (!project) throw new Error("Project not found");

        // Verify ownership through workspace
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        const { projectId, ...updates } = args;
        await ctx.db.patch(args.projectId, {
            ...updates,
            updatedAt: Date.now(),
        });
    },
});

export const updateStatus = mutation({
    args: {
        projectId: v.id("projects"),
        status: v.union(
            v.literal("active"),
            v.literal("completed"),
            v.literal("on_hold"),
            v.literal("archived")
        ),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const project = await ctx.db.get(args.projectId);
        if (!project) throw new Error("Project not found");

        // Verify ownership through workspace
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        await ctx.db.patch(args.projectId, {
            status: args.status,
            updatedAt: Date.now(),
        });
    },
});

export const remove = mutation({
    args: { projectId: v.id("projects") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const project = await ctx.db.get(args.projectId);
        if (!project) throw new Error("Project not found");

        // Verify ownership through workspace
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        // Cascade delete all milestones and tasks
        const milestones = await ctx.db
            .query("milestones")
            .withIndex("by_project", q => q.eq("projectId", args.projectId))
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

        await ctx.db.delete(args.projectId);
    },
});
