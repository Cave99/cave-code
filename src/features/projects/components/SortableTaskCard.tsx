'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TaskCard } from './TaskCard';
import { KanbanTask } from '@/features/projects/hooks/useKanban';

interface SortableTaskCardProps {
    task: KanbanTask;
    onClick?: (task: KanbanTask) => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
    onStatusChange?: (taskId: any, newStatus: string) => void;
    onDelete?: (taskId: any) => void;
    onSubtaskToggle?: (subtaskId: any, newStatus: string) => void;
    onSubtaskUpdate?: (subtaskId: any, updates: { title?: string }) => void;
    onSubtaskDelete?: (subtaskId: any) => void;
    onSubtaskAdd?: (parentTaskId: any, title: string) => void;
}

export function SortableTaskCard({ task, onClick, onPriorityChange, onStatusChange, onDelete, onSubtaskToggle, onSubtaskUpdate, onSubtaskDelete, onSubtaskAdd }: SortableTaskCardProps) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
        isOver,
        over,
    } = useSortable({
        id: task._id.toString(),
        data: {
            type: 'Task',
            task,
        },
        animateLayoutChanges: undefined, // Enable default layout animations
    });

    const style = {
        transform: CSS.Translate.toString(transform),
        transition,
    };

    // Determine if we should show a drop indicator above or below
    const showDropIndicator = isOver && over?.id !== task._id.toString();

    return (
        <div ref={setNodeRef} style={style} className="relative">
            {/* Drop indicator above */}
            {showDropIndicator && (
                <div className="absolute -top-1 left-0 right-0 h-0.5 bg-primary rounded-full z-10" />
            )}
            <TaskCard
                task={{ ...task, status: task.status || 'todo' }}
                isDragging={isDragging}
                isOver={isOver}
                onClick={() => onClick?.(task)}
                onPriorityChange={onPriorityChange}
                onStatusChange={onStatusChange}
                onDelete={onDelete}
                onSubtaskToggle={onSubtaskToggle}
                onSubtaskUpdate={onSubtaskUpdate}
                onSubtaskDelete={onSubtaskDelete}
                onSubtaskAdd={onSubtaskAdd}
                dragListeners={listeners}
                dragAttributes={attributes}
            />
        </div>
    );
}
