'use client';

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useCallback, useState } from "react";
import { Id } from "@/convex/_generated/dataModel";

export function useNotes(notebookId?: Id<"notebooks">) {
    const notes = useQuery(
        api.notes.listNotes,
        notebookId !== undefined ? { notebookId } : {}
    );
    
    const allTags = useQuery(api.notes.getAllTags);
    
    const createNote = useMutation(api.notes.createNote);
    const updateNote = useMutation(api.notes.updateNote);
    const deleteNote = useMutation(api.notes.deleteNote);
    
    const [isLoading, setIsLoading] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");

    const searchedNotes = useQuery(
        api.notes.searchNotes,
        searchQuery ? { query: searchQuery, notebookId } : "skip"
    );

    const createNewNote = useCallback(async (
        title: string,
        content?: string,
        tags?: string[],
        targetNotebookId?: Id<"notebooks">
    ) => {
        setIsLoading(true);
        try {
            return await createNote({
                title,
                content,
                tags,
                notebookId: targetNotebookId ?? notebookId,
            });
        } finally {
            setIsLoading(false);
        }
    }, [createNote, notebookId]);

    const updateExistingNote = useCallback(async (
        noteId: Id<"notes">,
        updates: {
            title?: string;
            content?: string;
            notebookId?: Id<"notebooks">;
            tags?: string[];
            isArchived?: boolean;
        }
    ) => {
        await updateNote({ noteId, ...updates });
    }, [updateNote]);

    const removeNote = useCallback(async (noteId: Id<"notes">) => {
        await deleteNote({ noteId });
    }, [deleteNote]);

    const archiveNote = useCallback(async (noteId: Id<"notes">) => {
        await updateNote({ noteId, isArchived: true });
    }, [updateNote]);

    const unarchiveNote = useCallback(async (noteId: Id<"notes">) => {
        await updateNote({ noteId, isArchived: false });
    }, [updateNote]);

    const moveNoteToNotebook = useCallback(async (
        noteId: Id<"notes">,
        targetNotebookId: Id<"notebooks"> | null
    ) => {
        await updateNote({ 
            noteId, 
            notebookId: targetNotebookId ?? undefined 
        });
    }, [updateNote]);

    return {
        notes: searchedNotes ?? notes,
        allTags,
        searchQuery,
        setSearchQuery,
        createNote: createNewNote,
        updateNote: updateExistingNote,
        deleteNote: removeNote,
        archiveNote,
        unarchiveNote,
        moveNoteToNotebook,
        isLoading,
    };
}

export function useNote(noteId: Id<"notes">) {
    const note = useQuery(api.notes.getNote, { noteId });
    const updateNote = useMutation(api.notes.updateNote);
    const deleteNote = useMutation(api.notes.deleteNote);

    const [isSaving, setIsSaving] = useState(false);

    const saveNote = useCallback(async (
        updates: {
            title?: string;
            content?: string;
            notebookId?: Id<"notebooks">;
            tags?: string[];
        }
    ) => {
        setIsSaving(true);
        try {
            await updateNote({ noteId, ...updates });
        } finally {
            setIsSaving(false);
        }
    }, [updateNote, noteId]);

    const removeNote = useCallback(async () => {
        await deleteNote({ noteId });
    }, [deleteNote, noteId]);

    return {
        note,
        saveNote,
        deleteNote: removeNote,
        isSaving,
    };
}
