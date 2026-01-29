'use client';

import { useMemo } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { AnimatePresence } from 'framer-motion';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { SortableTaskCard } from './SortableTaskCard';
import { KanbanTask } from '@/features/projects/hooks/useKanban';
import { QuickAddTask } from './QuickAddTask';
import { Id } from '@/convex/_generated/dataModel';

interface ListColumnProps {
    id: string;
    projectId: Id<"projects">;
    title: string;
    tasks: KanbanTask[];
    onTaskClick?: (task: KanbanTask) => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
    onStatusChange?: (taskId: any, newStatus: string) => void;
    onDelete?: (taskId: any) => void;
    onSubtaskToggle?: (subtaskId: any, newStatus: string) => void;
    onSubtaskUpdate?: (subtaskId: any, updates: { title?: string }) => void;
    onSubtaskDelete?: (subtaskId: any) => void;
    onSubtaskAdd?: (parentTaskId: any, title: string) => void;
}

export function ListColumn({ id, projectId, title, tasks, onTaskClick, onPriorityChange, onStatusChange, onDelete, onSubtaskToggle, onSubtaskUpdate, onSubtaskDelete, onSubtaskAdd }: ListColumnProps) {
    const { setNodeRef, isOver } = useDroppable({ id });

    // Memoize the items array to prevent unnecessary re-renders in SortableContext
    const taskIds = useMemo(() => tasks.map(t => t._id.toString()), [tasks]);

    // Always render the container so we can drop into it
    return (
        <div ref={setNodeRef} className={`rounded-lg transition-colors duration-200 p-2 -mx-2 ${isOver ? 'bg-surface/50 border-dashed border-2 border-primary/20' : 'border-2 border-transparent'}`}>
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3 px-1 flex items-center justify-between">
                <span>{title}</span>
                <span className="bg-surface px-2 py-0.5 rounded-full text-[10px]">{tasks.length}</span>
            </h3>
            <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
                <div className="space-y-2">
                    <AnimatePresence mode="popLayout">
                        {tasks.map((task) => (
                            <SortableTaskCard
                                key={task._id.toString()}
                                task={task}
                                onClick={onTaskClick}
                                onPriorityChange={onPriorityChange}
                                onStatusChange={onStatusChange}
                                onDelete={onDelete}
                                onSubtaskToggle={onSubtaskToggle}
                                onSubtaskUpdate={onSubtaskUpdate}
                                onSubtaskDelete={onSubtaskDelete}
                                onSubtaskAdd={onSubtaskAdd}
                            />
                        ))}
                    </AnimatePresence>
                </div>
            </SortableContext>
            <div className="mt-2">
                <QuickAddTask projectId={projectId} status={id} />
            </div>
        </div>
    );
}
