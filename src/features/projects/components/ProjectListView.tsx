'use client';

import {
    DndContext,
    DragOverlay,
    closestCenter,
    DragStartEvent,
    DragEndEvent,
    DragOverEvent,
    useSensor,
    useSensors,
    PointerSensor,
    defaultDropAnimationSideEffects,
    DropAnimation,
    MeasuringStrategy,
    UniqueIdentifier,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { KanbanTask } from '@/features/projects/hooks/useKanban';
import { ListColumn } from './ListColumn';
import { TaskCard } from './TaskCard';
import { QuickAddTask } from './QuickAddTask';
import { Id } from '@/convex/_generated/dataModel';
import { useState, useCallback, useMemo, useRef } from 'react';

interface ProjectListViewProps {
    projectId: string;
    columns: any[];
    tasks: Record<string, KanbanTask[]>;
    onTaskClick: (task: KanbanTask) => void;
    onDragEnd: (activeId: string, overId: string | null, newStatus: string, newIndex?: number) => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
    onStatusChange?: (taskId: any, newStatus: string) => void;
    onDelete?: (taskId: any) => void;
    onSubtaskToggle?: (subtaskId: any, newStatus: string) => void;
    onSubtaskUpdate?: (subtaskId: any, updates: { title?: string }) => void;
    onSubtaskDelete?: (subtaskId: any) => void;
    onSubtaskAdd?: (parentTaskId: any, title: string) => void;
}

// Drop animation configuration
const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
        styles: {
            active: {
                opacity: '0.0',
            },
        },
    }),
};

export function ProjectListView({ projectId, columns, tasks, onTaskClick, onDragEnd, onPriorityChange, onStatusChange, onDelete, onSubtaskToggle, onSubtaskUpdate, onSubtaskDelete, onSubtaskAdd }: ProjectListViewProps) {
    const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
    // Track final position without causing re-renders during drag
    const dragDataRef = useRef<{ overId: string | null; destColumn: string | null }>({ overId: null, destColumn: null });

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 10,
            },
        })
    );

    // Find the active task for the overlay
    const activeTask = useMemo(() => {
        if (!activeId) return null;
        for (const columnTasks of Object.values(tasks)) {
            const found = columnTasks.find(t => t._id.toString() === activeId);
            if (found) return found;
        }
        return null;
    }, [activeId, tasks]);

    const handleDragStart = useCallback((event: DragStartEvent) => {
        setActiveId(event.active.id);
        dragDataRef.current = { overId: null, destColumn: null };
    }, []);

    // Don't update any state during drag over - just track position in ref
    const handleDragOver = useCallback((event: DragOverEvent) => {
        const { over } = event;
        if (!over) {
            dragDataRef.current = { overId: null, destColumn: null };
            return;
        }

        const overId = over.id as string;

        // Check if over a column
        const column = columns.find(c => c.id === overId);
        if (column) {
            dragDataRef.current = { overId, destColumn: overId };
            return;
        }

        // Find which column the over item is in
        for (const [status, columnTasks] of Object.entries(tasks)) {
            if (columnTasks.some(t => t._id.toString() === overId)) {
                dragDataRef.current = { overId, destColumn: status };
                return;
            }
        }
    }, [columns, tasks]);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        const { active, over } = event;

        setActiveId(null);

        if (!over) return;

        const activeIdStr = active.id as string;
        const overId = over.id as string;

        // Find source column and task
        let sourceColumn: string | null = null;
        let sourceIndex = -1;

        for (const [status, columnTasks] of Object.entries(tasks)) {
            const idx = columnTasks.findIndex(t => t._id.toString() === activeIdStr);
            if (idx !== -1) {
                sourceColumn = status;
                sourceIndex = idx;
                break;
            }
        }

        if (!sourceColumn || sourceIndex === -1) return;

        // Determine destination column
        let destColumn = sourceColumn;
        const columnMatch = columns.find(c => c.id === overId);
        if (columnMatch) {
            destColumn = overId;
        } else {
            for (const [status, columnTasks] of Object.entries(tasks)) {
                if (columnTasks.some(t => t._id.toString() === overId)) {
                    destColumn = status;
                    break;
                }
            }
        }

        // Calculate new index
        let newIndex = 0;
        const destTasks = tasks[destColumn] || [];

        if (sourceColumn === destColumn) {
            // Same column - find new position
            const overIndex = destTasks.findIndex(t => t._id.toString() === overId);
            if (overIndex !== -1) {
                newIndex = overIndex;
            }
        } else {
            // Different column - find insert position
            const overIndex = destTasks.findIndex(t => t._id.toString() === overId);
            if (overIndex !== -1) {
                newIndex = overIndex;
            } else {
                newIndex = destTasks.length;
            }
        }

        onDragEnd(activeIdStr, overId, destColumn, newIndex);
    }, [tasks, columns, onDragEnd]);

    // Memoize column data from props directly - no local state
    const columnData = useMemo(() => {
        return columns.map(column => ({
            ...column,
            tasks: tasks[column.id] || []
        }));
    }, [columns, tasks]);

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            measuring={{
                droppable: {
                    strategy: MeasuringStrategy.BeforeDragging,
                },
            }}
        >
            <div className="flex-1 overflow-y-auto p-4 md:p-6">
                <div className="space-y-6 max-w-5xl mx-auto">
                    <div className="space-y-6 md:space-y-8">
                        {columnData.map((column) => (
                            <ListColumn
                                key={column.id}
                                id={column.id}
                                projectId={projectId as Id<"projects">}
                                title={column.title}
                                tasks={column.tasks}
                                onTaskClick={onTaskClick}
                                onPriorityChange={onPriorityChange}
                                onStatusChange={onStatusChange}
                                onDelete={onDelete}
                                onSubtaskToggle={onSubtaskToggle}
                                onSubtaskUpdate={onSubtaskUpdate}
                                onSubtaskDelete={onSubtaskDelete}
                                onSubtaskAdd={onSubtaskAdd}
                            />
                        ))}
                    </div>
                </div>
            </div>

            <DragOverlay dropAnimation={dropAnimation}>
                {activeTask ? (
                    <div className="w-full max-w-5xl">
                        <TaskCard
                            task={{ ...activeTask, status: activeTask.status || 'todo' }}
                            isDragging
                            isOverlay
                        />
                    </div>
                ) : null}
            </DragOverlay>
        </DndContext>
    );
}
