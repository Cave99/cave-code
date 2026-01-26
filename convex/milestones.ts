import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const create = mutation({
    args: {
        projectId: v.id("projects"),
        name: v.string(),
        description: v.optional(v.string()),
        dueDate: v.optional(v.number()),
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

        // Get max order for this project
        const existingMilestones = await ctx.db
            .query("milestones")
            .withIndex("by_project", q => q.eq("projectId", args.projectId))
            .collect();

        const maxOrder = existingMilestones.reduce((max, m) => Math.max(max, m.order), -1);

        return await ctx.db.insert("milestones", {
            projectId: args.projectId,
            name: args.name,
            description: args.description,
            dueDate: args.dueDate,
            status: "pending",
            order: maxOrder + 1,
            createdAt: Date.now(),
        });
    },
});

export const list = query({
    args: { projectId: v.id("projects") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        const project = await ctx.db.get(args.projectId);
        if (!project) return [];

        // Verify ownership through workspace
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            return [];
        }

        return await ctx.db
            .query("milestones")
            .withIndex("by_project_order", q => q.eq("projectId", args.projectId))
            .collect();
    },
});

export const update = mutation({
    args: {
        milestoneId: v.id("milestones"),
        name: v.optional(v.string()),
        description: v.optional(v.string()),
        dueDate: v.optional(v.number()),
        status: v.optional(v.union(
            v.literal("pending"),
            v.literal("in_progress"),
            v.literal("completed")
        )),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const milestone = await ctx.db.get(args.milestoneId);
        if (!milestone) throw new Error("Milestone not found");

        const project = await ctx.db.get(milestone.projectId);
        if (!project) throw new Error("Project not found");
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        const { milestoneId, ...updates } = args;
        await ctx.db.patch(args.milestoneId, updates);
    },
});

export const updateOrder = mutation({
    args: {
        milestoneId: v.id("milestones"),
        newOrder: v.number(),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const milestone = await ctx.db.get(args.milestoneId);
        if (!milestone) throw new Error("Milestone not found");

        const project = await ctx.db.get(milestone.projectId);
        if (!project) throw new Error("Project not found");
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        await ctx.db.patch(args.milestoneId, { order: args.newOrder });
    },
});

export const remove = mutation({
    args: { milestoneId: v.id("milestones") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const milestone = await ctx.db.get(args.milestoneId);
        if (!milestone) throw new Error("Milestone not found");

        const project = await ctx.db.get(milestone.projectId);
        if (!project) throw new Error("Project not found");
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            throw new Error("Unauthorized");
        }

        // Cascade delete all tasks in milestone
        const tasks = await ctx.db
            .query("tasks")
            .withIndex("by_milestone", q => q.eq("milestoneId", args.milestoneId))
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

        await ctx.db.delete(args.milestoneId);
    },
});
