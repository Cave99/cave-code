import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const send = mutation({
    args: {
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

        const messageId = await ctx.db.insert("messages", {
            conversationId: args.conversationId,
            role: args.role,
            content: args.content,
            reasoning: args.reasoning,
            toolCalls: args.toolCalls,
            createdAt: Date.now(),
        });

        // Update conversation updatedAt
        await ctx.db.patch(args.conversationId, {
            updatedAt: Date.now(),
        });

        return messageId;
    },
});

export const list = query({
    args: { conversationId: v.id("conversations") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            return [];
        }

        const conversation = await ctx.db.get(args.conversationId);
        if (!conversation || conversation.userId !== identity.subject) {
            throw new Error("Conversation not found");
        }

        return await ctx.db
            .query("messages")
            .withIndex("by_conversation", (q) => q.eq("conversationId", args.conversationId))
            .collect();
    },
});
