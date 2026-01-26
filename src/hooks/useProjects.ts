'use client';

import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useCallback, useState } from "react";
import { Id } from "../../convex/_generated/dataModel";

export function useProjects(workspaceId?: Id<"workspaces">) {
    const workspaces = useQuery(api.workspaces.list);
    // Use listAll to get all projects across all workspaces, or list for specific workspace
    const allProjects = useQuery(api.projects.listAll);
    const projectsByWorkspace = useQuery(
        api.projects.list,
        workspaceId ? { workspaceId } : "skip"
    );
    const projects = workspaceId ? projectsByWorkspace : allProjects;

    const createWorkspace = useMutation(api.workspaces.create);
    const createProject = useMutation(api.projects.create);
    const updateProjectStatus = useMutation(api.projects.updateStatus);
    const updateWorkspace = useMutation(api.workspaces.update);
    const removeWorkspace = useMutation(api.workspaces.remove);
    const removeProject = useMutation(api.projects.remove);

    const [isLoading, setIsLoading] = useState(false);

    const createNewWorkspace = useCallback(async (
        name: string,
        description?: string,
        color?: string
    ) => {
        setIsLoading(true);
        try {
            return await createWorkspace({ name, description, color });
        } finally {
            setIsLoading(false);
        }
    }, [createWorkspace]);

    const createNewProject = useCallback(async (
        workspaceId: Id<"workspaces">,
        name: string,
        description?: string,
        color?: string
    ) => {
        setIsLoading(true);
        try {
            return await createProject({ workspaceId, name, description, color });
        } finally {
            setIsLoading(false);
        }
    }, [createProject]);

    const archiveProject = useCallback(async (
        projectId: Id<"projects">,
        status: "active" | "completed" | "on_hold" | "archived"
    ) => {
        await updateProjectStatus({ projectId, status });
    }, [updateProjectStatus]);

    return {
        workspaces,
        projects,
        createWorkspace: createNewWorkspace,
        createProject: createNewProject,
        updateProjectStatus: archiveProject,
        updateWorkspace,
        removeWorkspace,
        removeProject,
        isLoading,
    };
}
