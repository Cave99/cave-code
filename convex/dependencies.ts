import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const addDependency = mutation({
    args: {
        taskId: v.id("tasks"),
        dependsOnTaskId: v.id("tasks"),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        // Prevent self-dependency
        if (args.taskId === args.dependsOnTaskId) {
            throw new Error("A task cannot depend on itself");
        }

        // Check for existing dependency
        const existing = await ctx.db
            .query("task_dependencies")
            .filter(q => q.and(
                q.eq(q.field("taskId"), args.taskId),
                q.eq(q.field("dependsOnTaskId"), args.dependsOnTaskId)
            ))
            .first();

        if (existing) {
            return existing._id;
        }

        return await ctx.db.insert("task_dependencies", {
            taskId: args.taskId,
            dependsOnTaskId: args.dependsOnTaskId,
            createdAt: Date.now(),
        });
    },
});

export const removeDependency = mutation({
    args: { dependencyId: v.id("task_dependencies") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        await ctx.db.delete(args.dependencyId);
    },
});

export const getTaskDependencies = query({
    args: { taskId: v.id("tasks") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;

        const dependencies = await ctx.db
            .query("task_dependencies")
            .withIndex("by_task", q => q.eq("taskId", args.taskId))
            .collect();

        const dependsOnTasks = await Promise.all(
            dependencies.map(async d => {
                const task = await ctx.db.get(d.dependsOnTaskId);
                return {
                    ...task,
                    dependencyId: d._id,
                };
            })
        );

        // Get reverse dependencies (tasks that depend on this task)
        const reverseDeps = await ctx.db
            .query("task_dependencies")
            .withIndex("by_depends_on", q => q.eq("dependsOnTaskId", args.taskId))
            .collect();

        const dependentTasks = await Promise.all(
            reverseDeps.map(async d => {
                const task = await ctx.db.get(d.taskId);
                return {
                    ...task,
                    dependencyId: d._id,
                };
            })
        );

        return {
            dependsOn: dependsOnTasks.filter(Boolean),
            dependents: dependentTasks.filter(Boolean),
        };
    },
});
