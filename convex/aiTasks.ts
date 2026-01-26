import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const generateTasks = mutation({
    args: {
        projectId: v.id("projects"),
        naturalLanguage: v.string(),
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

        // Create a milestone for the generated tasks
        const existingMilestones = await ctx.db
            .query("milestones")
            .withIndex("by_project", q => q.eq("projectId", args.projectId))
            .collect();

        const maxOrder = existingMilestones.reduce((max, m) => Math.max(max, m.order), -1);

        const milestoneId = await ctx.db.insert("milestones", {
            projectId: args.projectId,
            name: `AI: ${args.naturalLanguage.slice(0, 40)}...`,
            description: `Created from: "${args.naturalLanguage}"`,
            status: "in_progress",
            order: maxOrder + 1,
            createdAt: Date.now(),
        });

        return { milestoneId };
    },
});

// Internal function to bulk create tasks (called after AI parsing)
export const bulkCreateTasks = mutation({
    args: {
        milestoneId: v.id("milestones"),
        tasks: v.array(v.object({
            title: v.string(),
            description: v.optional(v.string()),
            priority: v.optional(v.string()),
            subtasks: v.optional(v.array(v.object({
                title: v.string(),
                description: v.optional(v.string()),
                priority: v.optional(v.string()),
            }))),
        })),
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

        const createdTasks: any[] = [];

        for (let i = 0; i < args.tasks.length; i++) {
            const taskData = args.tasks[i];

            const taskId = await ctx.db.insert("tasks", {
                milestoneId: args.milestoneId,
                title: taskData.title,
                description: taskData.description,
                status: "todo",
                priority: (taskData.priority as any) || "medium",
                order: i,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            });

            createdTasks.push(taskId);

            // Create subtasks if present
            if (taskData.subtasks) {
                for (let j = 0; j < taskData.subtasks.length; j++) {
                    const subtask = taskData.subtasks[j];
                    await ctx.db.insert("tasks", {
                        parentTaskId: taskId,
                        title: subtask.title,
                        description: subtask.description,
                        status: "todo",
                        priority: (subtask.priority as any) || "medium",
                        order: j,
                        createdAt: Date.now(),
                        updatedAt: Date.now(),
                    });
                }
            }
        }

        return createdTasks;
    },
});

export const getTaskGenerationContext = query({
    args: {
        projectId: v.id("projects"),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;

        const project = await ctx.db.get(args.projectId);
        if (!project) return null;

        // Verify ownership
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) return null;

        // Get User Settings for AI Context
        const userSettings = await ctx.db
            .query("userSettings")
            .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
            .first();

        const aiSettings = userSettings?.aiContextSettings || {};
        const includeProjectInfo = aiSettings.includeProjectInfo ?? true;
        const recentTasksCount = aiSettings.recentTasksCount ?? 3;
        const filterByStatus = aiSettings.filterByStatus || [];
        const filterByPriority = aiSettings.filterByPriority || [];
        const includeSubtasks = aiSettings.includeSubtasks ?? false;

        // Fetch Milestones
        const milestones = await ctx.db
            .query("milestones")
            .withIndex("by_project", q => q.eq("projectId", args.projectId))
            .collect();

        // Fetch Recent Tasks
        let recentTasks: any[] = [];

        if (recentTasksCount > 0) {
            let allTasksQuery = ctx.db
                .query("tasks")
                .withIndex("by_project", q => q.eq("projectId", args.projectId));

            let allTasks = await allTasksQuery.collect();

            // Filter
            if (filterByStatus.length > 0) {
                allTasks = allTasks.filter(t => t.status && filterByStatus.includes(t.status));
            }
            if (filterByPriority.length > 0) {
                allTasks = allTasks.filter(t => t.priority && filterByPriority.includes(t.priority));
            }

            // Exclude subtasks if not requested
            if (!includeSubtasks) {
                allTasks = allTasks.filter(t => !t.parentTaskId);
            }

            // Sort by updatedAt desc
            allTasks.sort((a, b) => b.updatedAt - a.updatedAt);

            // Take top N
            recentTasks = allTasks.slice(0, recentTasksCount);
        }

        return {
            project: includeProjectInfo ? { name: project.name, description: project.description } : undefined,
            recentTasks: recentTasks.map(t => ({
                title: t.title,
                status: t.status,
                priority: t.priority,
                description: t.description,
            })),
            milestones: milestones.map(m => ({
                name: m.name,
                status: m.status,
            })),
        };
    },
});

