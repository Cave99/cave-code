import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const getAIContextSettings = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;

        const settings = await ctx.db
            .query("userSettings")
            .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
            .first();

        return settings?.aiContextSettings || null;
    },
});

export const updateAIContextSettings = mutation({
    args: {
        aiContextSettings: v.object({
            includeProjectInfo: v.optional(v.boolean()),
            recentTasksCount: v.optional(v.number()),
            filterByStatus: v.optional(v.array(v.string())),
            filterByPriority: v.optional(v.array(v.string())),
            includeSubtasks: v.optional(v.boolean()),
        }),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const existing = await ctx.db
            .query("userSettings")
            .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
            .first();

        if (existing) {
            await ctx.db.patch(existing._id, {
                aiContextSettings: args.aiContextSettings,
                updatedAt: Date.now(),
            });
        } else {
            // Should create settings if not exist, though normally created on user creation
            // Assuming settings exist for now as per `settings.ts` pattern, but safe to insert
            await ctx.db.insert("userSettings", {
                userId: identity.subject,
                aiContextSettings: args.aiContextSettings,
                updatedAt: Date.now(),
            });
        }
    },
});
