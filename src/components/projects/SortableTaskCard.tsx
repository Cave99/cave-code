'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TaskCard } from './TaskCard';
import { KanbanTask } from '@/hooks/useKanban';

interface SortableTaskCardProps {
    task: KanbanTask;
    onClick?: (task: KanbanTask) => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
}

// Disable all layout animations during sorting to prevent measurement loops
function animateLayoutChanges() {
    return false;
}

export function SortableTaskCard({ task, onClick, onPriorityChange }: SortableTaskCardProps) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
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

    return (
        <TaskCard
            task={{ ...task, status: task.status || 'todo' }}
            isDragging={isDragging}
            onClick={() => onClick?.(task)}
            onPriorityChange={onPriorityChange}
            setNodeRef={setNodeRef}
            style={style}
            dragListeners={listeners}
            dragAttributes={attributes}
        />
    );
}
