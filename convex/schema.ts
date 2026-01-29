import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
    conversations: defineTable({
        userId: v.string(),
        title: v.string(),
        model: v.string(),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_userId", ["userId"]),
    messages: defineTable({
        conversationId: v.id("conversations"),
        role: v.union(v.literal("user"), v.literal("assistant")),
        content: v.string(),
        reasoning: v.optional(v.string()),
        toolCalls: v.optional(v.array(v.object({
            id: v.string(),
            name: v.string(),
            args: v.string(),
            result: v.optional(v.string()),
        }))),
        createdAt: v.number(),
    }).index("by_conversation", ["conversationId"]),
    userSettings: defineTable({
        userId: v.string(),
        defaultModel: v.optional(v.string()),
        theme: v.optional(v.union(v.literal("light"), v.literal("dark"), v.literal("system"))),
        // AI Context Settings
        aiContextSettings: v.optional(v.object({
            includeProjectInfo: v.optional(v.boolean()),
            recentTasksCount: v.optional(v.number()),
            filterByStatus: v.optional(v.array(v.string())), // simplified to string array for flexibility or use union if strict
            filterByPriority: v.optional(v.array(v.string())),
            includeSubtasks: v.optional(v.boolean()),
        })),
        systemPrompt: v.optional(v.string()),

        userName: v.optional(v.string()),
        userProfession: v.optional(v.string()),
        responseStyle: v.optional(v.string()),
        updatedAt: v.number(),
    }).index("by_userId", ["userId"]),

    // Project Management Tables
    workspaces: defineTable({
        userId: v.string(),
        name: v.string(),
        description: v.optional(v.string()),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_userId", ["userId"]),

    projects: defineTable({
        workspaceId: v.id("workspaces"),
        name: v.string(),
        description: v.optional(v.string()),
        status: v.optional(v.union(
            v.literal("active"),
            v.literal("completed"),
            v.literal("on_hold"),
            v.literal("archived")
        )),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_workspace", ["workspaceId"])
        .index("by_workspace_status", ["workspaceId", "status"]),

    milestones: defineTable({
        projectId: v.id("projects"),
        name: v.string(),
        description: v.optional(v.string()),
        dueDate: v.optional(v.number()),
        status: v.optional(v.union(
            v.literal("pending"),
            v.literal("in_progress"),
            v.literal("completed")
        )),
        order: v.number(),
        createdAt: v.number(),
    }).index("by_project", ["projectId"])
        .index("by_project_order", ["projectId", "order"]),

    tasks: defineTable({
        projectId: v.optional(v.id("projects")),
        milestoneId: v.optional(v.id("milestones")),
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
        order: v.number(),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_milestone", ["milestoneId"])
        .index("by_project", ["projectId"])
        .index("by_parent", ["parentTaskId"])
        .index("by_status", ["status"])
        .index("by_status_order", ["status", "order"]),

    tags: defineTable({
        userId: v.string(),
        name: v.string(),
        color: v.string(),
        createdAt: v.number(),
    }).index("by_userId", ["userId"])
        .index("by_user_name", ["userId", "name"]),

    task_tags: defineTable({
        taskId: v.id("tasks"),
        tagId: v.id("tags"),
    }).index("by_task", ["taskId"])
        .index("by_tag", ["tagId"]),

    task_dependencies: defineTable({
        taskId: v.id("tasks"),
        dependsOnTaskId: v.id("tasks"),
        createdAt: v.number(),
    }).index("by_task", ["taskId"])
        .index("by_depends_on", ["dependsOnTaskId"]),

    // Notes Feature Tables
    notebooks: defineTable({
        userId: v.string(),
        name: v.string(),
        color: v.optional(v.string()),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_userId", ["userId"]),

    notes: defineTable({
        userId: v.string(),
        notebookId: v.optional(v.id("notebooks")),
        title: v.string(),
        content: v.string(),
        tags: v.optional(v.array(v.string())),
        isArchived: v.optional(v.boolean()),
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_userId", ["userId"])
        .index("by_notebook", ["notebookId"])
        .index("by_user_updated", ["userId", "updatedAt"]),
});
