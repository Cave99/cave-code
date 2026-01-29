'use client';

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useCallback, useState } from "react";
import { Id } from "@/convex/_generated/dataModel";

export function useNotebooks() {
    const notebooks = useQuery(api.notes.listNotebooks);
    
    const createNotebook = useMutation(api.notes.createNotebook);
    const updateNotebook = useMutation(api.notes.updateNotebook);
    const deleteNotebook = useMutation(api.notes.deleteNotebook);
    
    const [isLoading, setIsLoading] = useState(false);

    const createNewNotebook = useCallback(async (
        name: string,
        color?: string
    ) => {
        setIsLoading(true);
        try {
            return await createNotebook({ name, color });
        } finally {
            setIsLoading(false);
        }
    }, [createNotebook]);

    const updateExistingNotebook = useCallback(async (
        notebookId: Id<"notebooks">,
        updates: { name?: string; color?: string }
    ) => {
        await updateNotebook({ notebookId, ...updates });
    }, [updateNotebook]);

    const removeNotebook = useCallback(async (notebookId: Id<"notebooks">) => {
        await deleteNotebook({ notebookId });
    }, [deleteNotebook]);

    return {
        notebooks,
        createNotebook: createNewNotebook,
        updateNotebook: updateExistingNotebook,
        deleteNotebook: removeNotebook,
        isLoading,
    };
}
