'use client';

import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { SortableTaskCard } from './SortableTaskCard';
import { KanbanTask } from '@/features/projects/hooks/useKanban';
import { QuickAddTask } from './QuickAddTask';
import { Id } from '@/convex/_generated/dataModel';

interface KanbanColumnProps {
    id: string;
    projectId: Id<"projects">;
    title: string;
    tasks: KanbanTask[];
    color?: string;
    onTaskClick?: (task: KanbanTask) => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
    onStatusChange?: (taskId: any, newStatus: string) => void;
    onDelete?: (taskId: any) => void;
    onSubtaskToggle?: (subtaskId: any, newStatus: string) => void;
    onSubtaskUpdate?: (subtaskId: any, updates: { title?: string }) => void;
    onSubtaskDelete?: (subtaskId: any) => void;
    onSubtaskAdd?: (parentTaskId: any, title: string) => void;
}

const columnColors: Record<string, string> = {
    todo: 'from-gray-500/5 to-gray-500/5',
    in_progress: 'from-blue-500/5 to-blue-500/5',
    review: 'from-purple-500/5 to-purple-500/5',
    done: 'from-green-500/5 to-green-500/5',
};

export function KanbanColumn({ id, projectId, title, tasks, color, onTaskClick, onPriorityChange, onStatusChange, onDelete, onSubtaskToggle, onSubtaskUpdate, onSubtaskDelete, onSubtaskAdd }: KanbanColumnProps) {
    const { setNodeRef, isOver } = useDroppable({ id });

    return (
        <div className="flex flex-col min-w-[260px] md:min-w-[300px] max-w-[260px] md:max-w-[300px]">
            {/* Column Header */}
            <div className={`flex items-center justify-between px-2 py-2 mb-3 rounded-t-lg bg-gradient-to-r ${columnColors[id] || 'from-gray-500/5'}`}>
                <div className="flex items-center gap-2">
                    <div
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: color || '#64748b' }}
                    />
                    <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                        {title}
                    </h3>
                    <span className="text-[10px] text-muted bg-surface px-2 py-0.5 rounded-full">
                        {tasks.length}
                    </span>
                </div>
            </div>

            {/* Tasks Container */}
            <div
                ref={setNodeRef}
                className={`
                    flex-1 p-2 rounded-b-lg transition-all min-h-[200px] flex flex-col gap-2
                    ${isOver ? 'bg-surface/30 ring-2 ring-blue-500/20' : ''}
                `}
            >
                <SortableContext items={tasks.map(t => t._id.toString())} strategy={verticalListSortingStrategy}>
                    <div className="space-y-2">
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
                    </div>
                </SortableContext>

                <div className="mt-2">
                    <QuickAddTask projectId={projectId} status={id} />
                </div>
            </div>
        </div>
    );
}
