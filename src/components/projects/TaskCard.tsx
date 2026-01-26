'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
    GripVertical,
    Clock,
    Flag,
    ChevronDown,
    ChevronRight,
    CheckCircle2,
    Circle,
    AlertCircle
} from 'lucide-react';
import { format } from 'date-fns';

interface TaskCardProps {
    task: {
        _id: any;
        title: string;
        description?: string;
        status: string;
        priority?: string;
        dueDate?: number;
        subtasks?: any[];
        tags?: any[];
        order: number;
    };
    isDragging?: boolean;
    isOverlay?: boolean;
    dragListeners?: any;
    dragAttributes?: any;
    setNodeRef?: (node: HTMLElement | null) => void;
    style?: React.CSSProperties;
    onClick?: () => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
}

const priorityConfig: Record<string, { icon: typeof AlertCircle; className: string; label: string }> = {
    urgent: { icon: AlertCircle, className: 'text-red-400 bg-red-400/10 border-red-400/20', label: 'Urgent' },
    high: { icon: Flag, className: 'text-orange-400 bg-orange-400/10 border-orange-400/20', label: 'High' },
    medium: { icon: Flag, className: 'text-yellow-400 bg-yellow-400/10 border-yellow-400/20', label: 'Medium' },
    low: { icon: Flag, className: 'text-green-400 bg-green-400/10 border-green-400/20', label: 'Low' },
};

const priorityOrder = ['low', 'medium', 'high', 'urgent'];

const statusConfig: Record<string, { icon: typeof Circle; color: string }> = {
    todo: { icon: Circle, color: 'text-muted' },
    in_progress: { icon: AlertCircle, color: 'text-blue-400' },
    review: { icon: AlertCircle, color: 'text-purple-400' },
    done: { icon: CheckCircle2, color: 'text-green-400' },
};

export function TaskCard({ task, isDragging, isOverlay, onClick, onPriorityChange, dragListeners, dragAttributes, setNodeRef, style }: TaskCardProps) {
    const [expanded, setExpanded] = useState(false);
    const priority = priorityConfig[task.priority || 'medium'];
    const status = statusConfig[task.status];
    const completedSubtasks = task.subtasks?.filter(s => s.status === 'done').length || 0;
    const totalSubtasks = task.subtasks?.length || 0;

    const isOverdue = task.dueDate && task.dueDate < Date.now() && task.status !== 'done';

    const handlePriorityClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!onPriorityChange) return;

        const currentPriority = task.priority || 'medium';
        const currentIndex = priorityOrder.indexOf(currentPriority);

        if (currentIndex < priorityOrder.length - 1) {
            const nextPriority = priorityOrder[currentIndex + 1];
            onPriorityChange(task._id, nextPriority);
        }
    };

    const isMaxPriority = (task.priority || 'medium') === 'urgent';

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={`
                relative p-4 rounded-lg
                ${isOverlay
                    ? 'bg-surface/60 backdrop-blur-md shadow-2xl ring-2 ring-blue-500/50 z-50 scale-105 rotate-2 cursor-grabbing'
                    : (isDragging ? 'bg-background/20 border-2 border-dashed border-primary/20 opacity-50' : 'bg-surface/60 backdrop-blur-md border border-border hover:border-foreground/10 cursor-pointer hover:scale-[1.02]')}
                transition-[box-shadow,background-color,border-color,transform] duration-200 group
            `}
            onClick={onClick}
        >
            {/* Drag Handle */}
            <div
                {...dragListeners}
                {...dragAttributes}
                className="absolute left-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 cursor-grab active:cursor-grabbing p-1 outline-none"
            >
                <GripVertical className="w-4 h-4 text-muted" />
            </div>

            <div className="pl-4">
                {/* Header */}
                <div className="flex items-start justify-between gap-2 mt-1">
                    <div className="flex items-center gap-3">
                        <status.icon className={`w-4 h-4 ${status.color}`} />
                        <h4 className="text-sm font-medium text-foreground">
                            {task.title}
                        </h4>
                    </div>
                    {task.priority && (
                        <button
                            onClick={handlePriorityClick}
                            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${priority.className} ${!isMaxPriority ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                        >
                            <priority.icon className="w-3 h-3" />
                            <span>{priority.label}</span>
                        </button>
                    )}
                </div>

                {/* Description Preview */}
                {task.description && (
                    <p className="text-xs text-muted line-clamp-2 mt-2 mb-3">
                        {task.description}
                    </p>
                )}

                {/* Footer */}
                <div className="flex items-center gap-3 text-[10px] text-muted mt-2">
                    {task.dueDate && (
                        <div className={`flex items-center gap-1 ${isOverdue ? 'text-red-400' : ''}`}>
                            <Clock className="w-3 h-3" />
                            <span>{format(task.dueDate, 'MMM d')}</span>
                        </div>
                    )}

                    {totalSubtasks > 0 && (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                setExpanded(!expanded);
                            }}
                            className="flex items-center gap-1 hover:text-foreground transition-colors"
                        >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{completedSubtasks}/{totalSubtasks}</span>
                            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                        </button>
                    )}

                    {/* Tags */}
                    {task.tags && task.tags.length > 0 && (
                        <div className="flex items-center gap-1">
                            {task.tags.slice(0, 2).map((tag: any) => (
                                <span
                                    key={tag._id}
                                    className="px-1.5 py-0.5 rounded text-[9px] font-medium"
                                    style={{
                                        backgroundColor: `${tag.color}20`,
                                        color: tag.color
                                    }}
                                >
                                    {tag.name}
                                </span>
                            ))}
                            {task.tags.length > 2 && (
                                <span className="text-[9px]">+{task.tags.length - 2}</span>
                            )}
                        </div>
                    )}
                </div>

                {/* Subtasks Expanded */}
                {expanded && task.subtasks && task.subtasks.length > 0 && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        className="mt-2 pt-2 border-t border-border space-y-1"
                    >
                        {task.subtasks.map((subtask: any) => (
                            <div key={subtask._id} className="flex items-center gap-2 text-xs">
                                {subtask.status === 'done' ? (
                                    <CheckCircle2 className="w-3 h-3 text-green-400" />
                                ) : (
                                    <Circle className="w-3 h-3 text-muted" />
                                )}
                                <span className={subtask.status === 'done' ? 'line-through text-muted' : 'text-muted'}>
                                    {subtask.title}
                                </span>
                            </div>
                        ))}
                    </motion.div>
                )}
            </div>
        </div >
    );
}
