'use client';

import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useCallback } from "react";
import { Id } from "../../convex/_generated/dataModel";

export function useTask(taskId: Id<"tasks"> | undefined) {
    const task = useQuery(
        api.tasks.getWithDetails,
        taskId ? { taskId } : "skip"
    );

    const updateTask = useMutation(api.tasks.update);
    const deleteTask = useMutation(api.tasks.remove);
    const addTagToTask = useMutation(api.tags.addToTask);
    const removeTagFromTask = useMutation(api.tags.removeFromTask);
    const addDependency = useMutation(api.dependencies.addDependency);
    const removeDependency = useMutation(api.dependencies.removeDependency);

    const update = useCallback(async (updates: {
        title?: string;
        description?: string;
        status?: "todo" | "in_progress" | "review" | "done" | "cancelled";
        priority?: "low" | "medium" | "high" | "urgent";
        dueDate?: number;
        milestoneId?: Id<"milestones">;
    }) => {
        if (!taskId) return;
        await updateTask({ taskId, ...updates });
    }, [taskId, updateTask]);

    const remove = useCallback(async () => {
        if (!taskId) return;
        await deleteTask({ taskId });
    }, [taskId, deleteTask]);

    const addTag = useCallback(async (tagId: Id<"tags">) => {
        if (!taskId) return;
        await addTagToTask({ taskId, tagId });
    }, [taskId, addTagToTask]);

    const removeTag = useCallback(async (tagId: Id<"tags">) => {
        if (!taskId) return;
        await removeTagFromTask({ taskId, tagId });
    }, [taskId, removeTagFromTask]);

    const addDep = useCallback(async (dependsOnTaskId: Id<"tasks">) => {
        if (!taskId) return;
        await addDependency({ taskId, dependsOnTaskId });
    }, [taskId, addDependency]);

    const removeDep = useCallback(async (dependencyId: Id<"task_dependencies">) => {
        await removeDependency({ dependencyId });
    }, [removeDependency]);

    return {
        task,
        update,
        remove,
        addTag,
        removeTag,
        addDep,
        removeDep,
    };
}

export function useTasksByMilestone(milestoneId: Id<"milestones"> | undefined) {
    const tasks = useQuery(
        api.tasks.listByMilestone,
        milestoneId ? { milestoneId } : "skip"
    );

    const createTask = useMutation(api.tasks.create);

    const add = useCallback(async (data: {
        title: string;
        description?: string;
        priority?: "low" | "medium" | "high" | "urgent";
        dueDate?: number;
    }) => {
        if (!milestoneId) return;
        return await createTask({
            milestoneId,
            ...data,
        });
    }, [milestoneId, createTask]);

    return { tasks, add };
}

export function useSubtasks(parentTaskId: Id<"tasks"> | undefined) {
    const subtasks = useQuery(
        api.tasks.listByParent,
        parentTaskId ? { parentTaskId } : "skip"
    );

    const createSubtask = useMutation(api.tasks.create);

    const add = useCallback(async (data: {
        title: string;
        description?: string;
        priority?: "low" | "medium" | "high" | "urgent";
        dueDate?: number;
    }) => {
        if (!parentTaskId) return;
        return await createSubtask({
            parentTaskId,
            ...data,
        });
    }, [parentTaskId, createSubtask]);

    return { subtasks, add };
}
