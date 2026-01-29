'use client';

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useCallback, useState, useEffect, useMemo, useRef } from "react";
import { Id } from "@/convex/_generated/dataModel";

export interface KanbanTask {
    _id: Id<"tasks">;
    _creationTime: number;
    milestoneId?: Id<"milestones">;
    parentTaskId?: Id<"tasks">;
    title: string;
    description?: string;
    status?: "todo" | "in_progress" | "review" | "done" | "cancelled";
    priority?: "low" | "medium" | "high" | "urgent";
    dueDate?: number;
    order: number;
    createdAt: number;
    updatedAt: number;
    tags?: any[];
    subtasks?: KanbanTask[];
}

export interface KanbanColumn {
    id: string;
    title: string;
    tasks: KanbanTask[];
}

export function useKanban(projectId: Id<"projects">) {
    const kanbanData = useQuery(api.kanban.getKanbanBoard, { projectId });
    const reorderTasks = useMutation(api.kanban.reorderTasks);
    const updateTask = useMutation(api.tasks.update);
    const updateTaskOrder = useMutation(api.tasks.updateOrder);
    const createTask = useMutation(api.tasks.create);
    const deleteTask = useMutation(api.tasks.remove);
    const toggleSubtask = useMutation(api.tasks.toggleSubtask);
    const updateSubtask = useMutation(api.tasks.updateSubtask);
    const createSubtask = useMutation(api.tasks.create);

    const [draggedTask, setDraggedTask] = useState<KanbanTask | null>(null);
    const [optimisticColumns, setOptimisticColumns] = useState<any>(null);
    // Use a ref to track if we're in the middle of a drag operation
    const isDraggingRef = useRef(false);

    // Sync optimistic state with server data when not dragging
    // This MUST be in useEffect to avoid setState during render (causes infinite loop)
    useEffect(() => {
        if (kanbanData && !isDraggingRef.current && !draggedTask) {
            setOptimisticColumns(kanbanData.columns);
        }
    }, [kanbanData, draggedTask]);

    const handleDragEnd = useCallback(async (
        activeTaskId: string,
        overTaskId: string | null,
        newStatus: string,
        newIndex?: number
    ) => {
        if (!kanbanData?.columns) return;

        // Mark dragging as complete
        isDraggingRef.current = false;

        // Use current optimistic state as base
        const currentColumns = optimisticColumns || kanbanData.columns;

        // Calculate new order positions
        const updates: Array<{ taskId: Id<"tasks">; status: string; order: number }> = [];

        // Deep copy columns to modify safely - preserve subtasks
        const nextColumns: Record<string, KanbanTask[]> = {};
        for (const [status, tasks] of Object.entries(currentColumns)) {
            nextColumns[status] = (tasks as KanbanTask[]).map((task: KanbanTask) => ({
                ...task,
                subtasks: task.subtasks ? [...task.subtasks] : undefined
            }));
        }

        // Find source column
        const sourceStatus = Object.keys(nextColumns).find(status =>
            // @ts-ignore
            nextColumns[status].some(t => t._id.toString() === activeTaskId)
        );

        if (!sourceStatus) return;

        // Remove task from source
        // @ts-ignore
        const sourceList = nextColumns[sourceStatus];
        const taskIndex = sourceList.findIndex((t: any) => t._id.toString() === activeTaskId);
        const [movedTask] = sourceList.splice(taskIndex, 1);

        // Update task status
        movedTask.status = newStatus as KanbanTask["status"];

        // Insert into destination
        // @ts-ignore
        const destList = nextColumns[newStatus] || [];

        // If newIndex is provided (from real-time reordering), use it directly
        // Otherwise fall back to finding position based on overTaskId
        let targetIndex: number;
        if (newIndex !== undefined) {
            targetIndex = newIndex;
        } else if (overTaskId) {
            const overIndex = destList.findIndex((t: any) => t._id.toString() === overTaskId);
            targetIndex = overIndex >= 0 ? overIndex : destList.length;
        } else {
            targetIndex = destList.length;
        }

        destList.splice(targetIndex, 0, movedTask);
        // @ts-ignore
        nextColumns[newStatus] = destList; // Reassign in case it was created new

        // Update optimistic state immediately
        setOptimisticColumns(nextColumns);
        setDraggedTask(null);

        // Now calculate updates for server
        // We need to re-index the destination column tasks to ensure order is correct
        destList.forEach((task: any, index: number) => {
            updates.push({
                taskId: task._id as Id<"tasks">,
                status: newStatus,
                order: index,
            });
        });

        // Also re-index source column if it's different, to fill gaps
        if (sourceStatus !== newStatus) {
            sourceList.forEach((task: any, index: number) => {
                updates.push({
                    taskId: task._id as Id<"tasks">,
                    status: sourceStatus,
                    order: index,
                });
            });
        }

        if (updates.length > 0) {
            await reorderTasks({ updates });
        }
    }, [kanbanData, reorderTasks, optimisticColumns]);

    const setDraggedTaskWithRef = useCallback((task: KanbanTask | null) => {
        isDraggingRef.current = task !== null;
        setDraggedTask(task);
    }, []);

    const moveTask = useCallback(async (
        taskId: Id<"tasks">,
        newStatus: string,
        newOrder: number
    ) => {
        await updateTaskOrder({
            taskId,
            newOrder,
            newStatus,
        });
    }, [updateTaskOrder]);

    const updateTaskStatus = useCallback(async (
        taskId: Id<"tasks">,
        status: KanbanTask["status"]
    ) => {
        await updateTask({ taskId, status });
    }, [updateTask]);

    const updateTaskPriority = useCallback(async (
        taskId: Id<"tasks">,
        priority: KanbanTask["priority"]
    ) => {
        await updateTask({ taskId, priority });
    }, [updateTask]);

    const addTask = useCallback(async (
        milestoneId: Id<"milestones"> | undefined,
        title: string,
        description?: string,
        status: KanbanTask["status"] = "todo",
        priority: KanbanTask["priority"] = "low"
    ) => {
        return await createTask({
            milestoneId,
            projectId, // Ensure task is linked to project
            title,
            description,
            status,
            priority,
        });
    }, [createTask, projectId]);

    const removeTask = useCallback(async (taskId: Id<"tasks">) => {
        await deleteTask({ taskId });
    }, [deleteTask]);

    const toggleSubtaskStatus = useCallback(async (
        subtaskId: Id<"tasks">,
        status: "todo" | "in_progress" | "review" | "done" | "cancelled"
    ) => {
        await toggleSubtask({ subtaskId, status });
    }, [toggleSubtask]);

    const updateSubtaskTitle = useCallback(async (
        subtaskId: Id<"tasks">,
        title: string
    ) => {
        await updateSubtask({ subtaskId, title });
    }, [updateSubtask]);

    const addSubtask = useCallback(async (
        parentTaskId: Id<"tasks">,
        title: string
    ) => {
        await createSubtask({
            parentTaskId,
            title,
            status: "todo",
            priority: "low",
        });
    }, [createSubtask]);

    const deleteSubtask = useCallback(async (subtaskId: Id<"tasks">) => {
        await deleteTask({ taskId: subtaskId });
    }, [deleteTask]);

    // Memoize the returned data to prevent creating new object references on every render
    // This is CRITICAL to prevent infinite update loops in consuming components
    const memoizedKanbanData = useMemo(() => {
        if (!kanbanData) return kanbanData;

        // Only create new object if we have optimistic columns that differ
        const columns = optimisticColumns || kanbanData.columns;

        // If columns are the same reference, return original
        if (columns === kanbanData.columns) {
            return kanbanData;
        }

        // Otherwise return a new object with the optimistic columns
        return {
            ...kanbanData,
            columns,
        };
    }, [kanbanData, optimisticColumns]);

    return {
        kanbanData: memoizedKanbanData,
        isLoading: kanbanData === undefined,
        draggedTask,
        setDraggedTask: setDraggedTaskWithRef,
        handleDragEnd,
        moveTask,
        updateTaskStatus,
        updateTaskPriority,
        addTask,
        removeTask,
        toggleSubtaskStatus,
        updateSubtaskTitle,
        addSubtask,
        deleteSubtask,
    };
}
