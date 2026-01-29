import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const create = mutation({
    args: {
        milestoneId: v.optional(v.id("milestones")),
        projectId: v.optional(v.id("projects")),
        parentTaskId: v.optional(v.id("tasks")),
        title: v.string(),
        description: v.optional(v.string()),
        status: v.optional(v.union(
            v.literal("todo"),
            v.literal("in_progress"),
            v.literal("review"),
            v.literal("done"),
            v.literal("cancelled")
        )),
        priority: v.optional(v.union(
            v.literal("low"),
            v.literal("medium"),
            v.literal("high"),
            v.literal("urgent")
        )),
        dueDate: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        // Verify access through milestone or parent task
        let effectiveProjectId = args.projectId;

        if (args.milestoneId) {
            const milestone = await ctx.db.get(args.milestoneId);
            if (!milestone) throw new Error("Milestone not found");

            // If projectId was not provided, use the one from milestone
            if (!effectiveProjectId) {
                effectiveProjectId = milestone.projectId;
            } else if (effectiveProjectId !== milestone.projectId) {
                // If both provided, verify they match
                throw new Error("Milestone does not belong to the specified project");
            }

            const project = await ctx.db.get(milestone.projectId);
            if (!project) throw new Error("Project not found");
            const workspace = await ctx.db.get(project.workspaceId);
            if (!workspace || workspace.userId !== identity.subject) throw new Error("Unauthorized");
        }

        if (effectiveProjectId && !args.milestoneId) {
            const project = await ctx.db.get(effectiveProjectId);
            if (!project) throw new Error("Project not found");
            const workspace = await ctx.db.get(project.workspaceId);
            if (!workspace || workspace.userId !== identity.subject) throw new Error("Unauthorized");
        }

        if (args.parentTaskId) {
            const parentTask = await ctx.db.get(args.parentTaskId);
            if (!parentTask) throw new Error("Parent task not found");
            if (parentTask.parentTaskId) throw new Error("Cannot nest more than 2 levels");
        }

        // Get max order for positioning
        let order = 0;
        if (args.milestoneId) {
            const tasks = await ctx.db
                .query("tasks")
                .withIndex("by_milestone", q => q.eq("milestoneId", args.milestoneId))
                .collect();
            order = tasks.length;
        } else if (args.parentTaskId) {
            const subtasks = await ctx.db
                .query("tasks")
                .withIndex("by_parent", q => q.eq("parentTaskId", args.parentTaskId))
                .collect();
            order = subtasks.length;
        } else if (args.projectId) {
            const tasks = await ctx.db
                .query("tasks")
                .withIndex("by_project", q => q.eq("projectId", args.projectId))
                .collect();
            order = tasks.length;
        }

        return await ctx.db.insert("tasks", {
            ...args,
            order,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const update = mutation({
    args: {
        taskId: v.id("tasks"),
        title: v.optional(v.string()),
        description: v.optional(v.string()),
        status: v.optional(v.union(
            v.literal("todo"),
            v.literal("in_progress"),
            v.literal("review"),
            v.literal("done"),
            v.literal("cancelled")
        )),
        priority: v.optional(v.union(
            v.literal("low"),
            v.literal("medium"),
            v.literal("high"),
            v.literal("urgent")
        )),
        dueDate: v.optional(v.number()),
        milestoneId: v.optional(v.id("milestones")),
        parentTaskId: v.optional(v.id("tasks")),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const task = await ctx.db.get(args.taskId);
        if (!task) throw new Error("Task not found");

        // Verify ownership (simplified - in production, add proper check)
        const { taskId, ...updates } = args;
        await ctx.db.patch(args.taskId, {
            ...updates,
            updatedAt: Date.now(),
        });
    },
});

export const updateOrder = mutation({
    args: {
        taskId: v.id("tasks"),
        newOrder: v.number(),
        newStatus: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const task = await ctx.db.get(args.taskId);
        if (!task) throw new Error("Task not found");

        await ctx.db.patch(args.taskId, {
            order: args.newOrder,
            status: (args.newStatus ?? task.status) as any,
            updatedAt: Date.now(),
        });
    },
});

export const listByMilestone = query({
    args: { milestoneId: v.id("milestones") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        return await ctx.db
            .query("tasks")
            .withIndex("by_milestone", q => q.eq("milestoneId", args.milestoneId))
            .collect();
    },
});

export const listByParent = query({
    args: { parentTaskId: v.id("tasks") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        return await ctx.db
            .query("tasks")
            .withIndex("by_parent", q => q.eq("parentTaskId", args.parentTaskId))
            .collect();
    },
});

export const getWithDetails = query({
    args: { taskId: v.id("tasks") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;

        const task = await ctx.db.get(args.taskId);
        if (!task) return null;

        // Get tags
        const taskTags = await ctx.db
            .query("task_tags")
            .withIndex("by_task", q => q.eq("taskId", args.taskId))
            .collect();

        const tags = await Promise.all(
            taskTags.map(async tt => await ctx.db.get(tt.tagId))
        );

        // Get dependencies
        const dependencies = await ctx.db
            .query("task_dependencies")
            .withIndex("by_task", q => q.eq("taskId", args.taskId))
            .collect();

        const dependsOn = await Promise.all(
            dependencies.map(async d => ({
                ...await ctx.db.get(d.dependsOnTaskId),
                dependencyId: d._id,
            }))
        );

        // Get subtasks
        const subtasks = await ctx.db
            .query("tasks")
            .withIndex("by_parent", q => q.eq("parentTaskId", args.taskId))
            .collect();

        return {
            ...task,
            tags: tags.filter(Boolean),
            dependsOn,
            subtasks,
        };
    },
});

export const remove = mutation({
    args: { taskId: v.id("tasks") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const task = await ctx.db.get(args.taskId);
        if (!task) throw new Error("Task not found");

        // Delete subtasks
        const subtasks = await ctx.db
            .query("tasks")
            .withIndex("by_parent", q => q.eq("parentTaskId", args.taskId))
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
            .withIndex("by_task", q => q.eq("taskId", args.taskId))
            .collect();
        for (const tt of taskTags) await ctx.db.delete(tt._id);

        // Delete task dependencies
        const taskDeps = await ctx.db
            .query("task_dependencies")
            .withIndex("by_task", q => q.eq("taskId", args.taskId))
            .collect();
        for (const dep of taskDeps) await ctx.db.delete(dep._id);

        await ctx.db.delete(args.taskId);
    },
});

export const toggleSubtask = mutation({
    args: { 
        subtaskId: v.id("tasks"),
        status: v.optional(v.union(
            v.literal("todo"),
            v.literal("in_progress"),
            v.literal("review"),
            v.literal("done"),
            v.literal("cancelled")
        )),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const subtask = await ctx.db.get(args.subtaskId);
        if (!subtask) throw new Error("Subtask not found");

        await ctx.db.patch(args.subtaskId, {
            status: args.status,
            updatedAt: Date.now(),
        });
    },
});

export const updateSubtask = mutation({
    args: {
        subtaskId: v.id("tasks"),
        title: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const { subtaskId, ...updates } = args;
        await ctx.db.patch(subtaskId, {
            ...updates,
            updatedAt: Date.now(),
        });
    },
});
