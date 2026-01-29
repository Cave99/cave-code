import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

// Notebook CRUD operations
export const createNotebook = mutation({
    args: {
        name: v.string(),
        color: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        return await ctx.db.insert("notebooks", {
            userId: identity.subject,
            ...args,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const listNotebooks = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        return await ctx.db
            .query("notebooks")
            .withIndex("by_userId", q => q.eq("userId", identity.subject))
            .order("desc")
            .collect();
    },
});

export const getNotebook = query({
    args: { notebookId: v.id("notebooks") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const notebook = await ctx.db.get(args.notebookId);
        if (!notebook || notebook.userId !== identity.subject) {
            throw new Error("Notebook not found");
        }
        return notebook;
    },
});

export const updateNotebook = mutation({
    args: {
        notebookId: v.id("notebooks"),
        name: v.optional(v.string()),
        color: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const notebook = await ctx.db.get(args.notebookId);
        if (!notebook || notebook.userId !== identity.subject) {
            throw new Error("Notebook not found");
        }

        const { notebookId, ...updates } = args;
        await ctx.db.patch(args.notebookId, {
            ...updates,
            updatedAt: Date.now(),
        });
    },
});

export const deleteNotebook = mutation({
    args: { notebookId: v.id("notebooks") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const notebook = await ctx.db.get(args.notebookId);
        if (!notebook || notebook.userId !== identity.subject) {
            throw new Error("Notebook not found");
        }

        // Move all notes in this notebook to uncategorized (null notebookId)
        const notes = await ctx.db
            .query("notes")
            .withIndex("by_notebook", q => q.eq("notebookId", args.notebookId))
            .collect();

        for (const note of notes) {
            await ctx.db.patch(note._id, {
                notebookId: undefined,
                updatedAt: Date.now(),
            });
        }

        await ctx.db.delete(args.notebookId);
    },
});

// Note CRUD operations
export const createNote = mutation({
    args: {
        title: v.string(),
        content: v.optional(v.string()),
        notebookId: v.optional(v.id("notebooks")),
        tags: v.optional(v.array(v.string())),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        // Verify notebook ownership if provided
        if (args.notebookId) {
            const notebook = await ctx.db.get(args.notebookId);
            if (!notebook || notebook.userId !== identity.subject) {
                throw new Error("Notebook not found");
            }
        }

        return await ctx.db.insert("notes", {
            userId: identity.subject,
            title: args.title,
            content: args.content ?? "",
            notebookId: args.notebookId,
            tags: args.tags ?? [],
            isArchived: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const listNotes = query({
    args: {
        notebookId: v.optional(v.id("notebooks")),
        includeArchived: v.optional(v.boolean()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        let query = ctx.db
            .query("notes")
            .withIndex("by_userId", q => q.eq("userId", identity.subject));

        if (args.notebookId) {
            // Verify notebook ownership
            const notebook = await ctx.db.get(args.notebookId);
            if (!notebook || notebook.userId !== identity.subject) {
                return [];
            }
            query = ctx.db
                .query("notes")
                .withIndex("by_notebook", q => q.eq("notebookId", args.notebookId));
        }

        const notes = await query.order("desc").collect();

        // Filter out archived notes unless explicitly requested
        if (!args.includeArchived) {
            return notes.filter(note => !note.isArchived);
        }

        return notes;
    },
});

export const getNote = query({
    args: { noteId: v.id("notes") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const note = await ctx.db.get(args.noteId);
        if (!note || note.userId !== identity.subject) {
            throw new Error("Note not found");
        }
        return note;
    },
});

export const updateNote = mutation({
    args: {
        noteId: v.id("notes"),
        title: v.optional(v.string()),
        content: v.optional(v.string()),
        notebookId: v.optional(v.id("notebooks")),
        tags: v.optional(v.array(v.string())),
        isArchived: v.optional(v.boolean()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const note = await ctx.db.get(args.noteId);
        if (!note || note.userId !== identity.subject) {
            throw new Error("Note not found");
        }

        // Verify notebook ownership if moving to a different notebook
        if (args.notebookId && args.notebookId !== note.notebookId) {
            const notebook = await ctx.db.get(args.notebookId);
            if (!notebook || notebook.userId !== identity.subject) {
                throw new Error("Notebook not found");
            }
        }

        const { noteId, ...updates } = args;
        await ctx.db.patch(args.noteId, {
            ...updates,
            updatedAt: Date.now(),
        });
    },
});

export const deleteNote = mutation({
    args: { noteId: v.id("notes") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Not authenticated");

        const note = await ctx.db.get(args.noteId);
        if (!note || note.userId !== identity.subject) {
            throw new Error("Note not found");
        }

        await ctx.db.delete(args.noteId);
    },
});

// Search notes by title and content
export const searchNotes = query({
    args: {
        query: v.string(),
        notebookId: v.optional(v.id("notebooks")),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        let notesQuery = ctx.db
            .query("notes")
            .withIndex("by_userId", q => q.eq("userId", identity.subject));

        if (args.notebookId) {
            // Verify notebook ownership
            const notebook = await ctx.db.get(args.notebookId);
            if (!notebook || notebook.userId !== identity.subject) {
                return [];
            }
            notesQuery = ctx.db
                .query("notes")
                .withIndex("by_notebook", q => q.eq("notebookId", args.notebookId));
        }

        const notes = await notesQuery.collect();
        const searchTerm = args.query.toLowerCase();

        return notes
            .filter(note => 
                !note.isArchived && (
                    note.title.toLowerCase().includes(searchTerm) ||
                    note.content.toLowerCase().includes(searchTerm) ||
                    note.tags?.some(tag => tag.toLowerCase().includes(searchTerm))
                )
            )
            .sort((a, b) => b.updatedAt - a.updatedAt);
    },
});

// Get all unique tags for a user
export const getAllTags = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return [];

        const notes = await ctx.db
            .query("notes")
            .withIndex("by_userId", q => q.eq("userId", identity.subject))
            .collect();

        const tagSet = new Set<string>();
        notes.forEach(note => {
            note.tags?.forEach(tag => tagSet.add(tag));
        });

        return Array.from(tagSet).sort();
    },
});
