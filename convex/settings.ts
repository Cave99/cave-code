import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const get = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;

        const settings = await ctx.db
            .query("userSettings")
            .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
            .first();

        return settings;
    },
});

export const upsert = mutation({
    args: {
        defaultModel: v.optional(v.string()),
        theme: v.optional(v.union(v.literal("light"), v.literal("dark"), v.literal("system"))),
        systemPrompt: v.optional(v.string()),
        userName: v.optional(v.string()),
        userProfession: v.optional(v.string()),
        responseStyle: v.optional(v.string()),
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
                ...args,
                updatedAt: Date.now(),
            });
            return existing._id;
        } else {
            return await ctx.db.insert("userSettings", {
                userId: identity.subject,
                ...args,
                updatedAt: Date.now(),
            });
        }
    },
});
