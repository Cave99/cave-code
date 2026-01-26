import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const create = mutation({
    args: {
        title: v.string(),
        model: v.string(),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            throw new Error("Not authenticated");
        }

        const conversationId = await ctx.db.insert("conversations", {
            userId: identity.subject,
            title: args.title,
            model: args.model,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });

        return conversationId;
    },
});

export const list = query({
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            return [];
        }

        return await ctx.db
            .query("conversations")
            .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
            .order("desc")
            .collect();
    },
});

export const get = query({
    args: { conversationId: v.id("conversations") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            throw new Error("Not authenticated");
        }

        const conversation = await ctx.db.get(args.conversationId);
        if (!conversation || conversation.userId !== identity.subject) {
            throw new Error("Conversation not found");
        }

        return conversation;
    },
});

export const update = mutation({
    args: {
        conversationId: v.id("conversations"),
        title: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            throw new Error("Not authenticated");
        }

        const conversation = await ctx.db.get(args.conversationId);
        if (!conversation || conversation.userId !== identity.subject) {
            throw new Error("Conversation not found");
        }

        await ctx.db.patch(args.conversationId, {
            ...(args.title && { title: args.title }),
            updatedAt: Date.now(),
        });
    },
});

export const remove = mutation({
    args: { conversationId: v.id("conversations") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            throw new Error("Not authenticated");
        }

        const conversation = await ctx.db.get(args.conversationId);
        if (!conversation || conversation.userId !== identity.subject) {
            throw new Error("Conversation not found");
        }

        // Delete all messages in the conversation
        const messages = await ctx.db
            .query("messages")
            .withIndex("by_conversation", (q) => q.eq("conversationId", args.conversationId))
            .collect();

        for (const message of messages) {
            await ctx.db.delete(message._id);
        }

        await ctx.db.delete(args.conversationId);
    },
});
