import { v } from "convex/values";
import { query, mutation } from "./_generated/server";

export const getKanbanBoard = query({
    args: { projectId: v.id("projects") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;

        const project = await ctx.db.get(args.projectId);
        if (!project) return null;

        // Verify ownership through workspace
        const workspace = await ctx.db.get(project.workspaceId);
        if (!workspace || workspace.userId !== identity.subject) {
            return null;
        }

        // Get all milestones for the project
        const milestones = await ctx.db
            .query("milestones")
            .withIndex("by_project_order", q => q.eq("projectId", args.projectId))
            .collect();

        // Get tasks for this project directly
        const directTasks = await ctx.db
            .query("tasks")
            .withIndex("by_project", q => q.eq("projectId", args.projectId))
            .collect();

        // Also get tasks from milestones (to support tasks created before projectId was added or created via milestone association)
        const milestoneTasksRaw = await Promise.all(
            milestones.map(m =>
                ctx.db
                    .query("tasks")
                    .withIndex("by_milestone", q => q.eq("milestoneId", m._id))
                    .collect()
            )
        );
        const milestoneTasks = milestoneTasksRaw.flat();

        // Merge and deduplicate tasks (in case a task has both projectId and milestoneId)
        const taskMap = new Map();
        [...directTasks, ...milestoneTasks].forEach(t => {
            if (!t.parentTaskId) { // Only include top-level tasks
                taskMap.set(t._id, t);
            }
        });

        const projectTasks = Array.from(taskMap.values());

        // Get tags for all tasks
        const taskTags = await ctx.db.query("task_tags").collect();
        const tags = await ctx.db.query("tags").collect();

        // Build tag lookup
        const tagById = new Map(tags.map(t => [t._id, t]));

        // Organize by status
        const columns = {
            todo: [] as typeof projectTasks,
            in_progress: [] as typeof projectTasks,
            review: [] as typeof projectTasks,
            done: [] as typeof projectTasks,
        };

        for (const task of projectTasks) {
            const taskTagRelations = taskTags.filter(tt => tt.taskId === task._id);
            const taskTagsList = taskTagRelations
                .map(tt => tagById.get(tt.tagId))
                .filter(Boolean);

            const subtasks = await ctx.db
                .query("tasks")
                .withIndex("by_parent", q => q.eq("parentTaskId", task._id))
                .collect();
            
            console.log(`Task ${task._id} has ${subtasks.length} subtasks`);

            const enrichedSubtasks = subtasks.map(st => {
                const subTagRelations = taskTags.filter(tt => tt.taskId === st._id);
                const subTagsList = subTagRelations
                    .map(tt => tagById.get(tt.tagId))
                    .filter(Boolean);
                return {
                    ...st,
                    tags: subTagsList,
                };
            });

            const enrichedTask = {
                ...task,
                tags: taskTagsList,
                subtasks: enrichedSubtasks,
            };

            if (task.status && columns[task.status as keyof typeof columns]) {
                columns[task.status as keyof typeof columns].push(enrichedTask);
            } else {
                columns.todo.push(enrichedTask);
            }
        }

        // Sort each column by order
        for (const col of Object.values(columns)) {
            col.sort((a, b) => a.order - b.order);
        }

        return {
            project,
            milestones,
            columns,
        };
    },
});

export const reorderTasks = mutation({
    args: {
        updates: v.array(v.object({
            taskId: v.id("tasks"),
            status: v.string(),
            order: v.number(),
        })),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        // Batch update all tasks
        for (const update of args.updates) {
            await ctx.db.patch(update.taskId, {
                status: update.status as any,
                order: update.order,
                updatedAt: Date.now(),
            });
        }
    },
});
