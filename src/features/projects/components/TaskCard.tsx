'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
    GripVertical,
    Clock,
    Flag,
    ChevronDown,
    ChevronUp,
    CheckCircle2,
    Circle,
    AlertCircle,
    Trash2,
    Plus,
    AlertTriangle
} from 'lucide-react';
import { format } from 'date-fns';
import { useSubtasks } from '@/features/projects/hooks/useTasks';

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
    isOver?: boolean;
    dragListeners?: any;
    dragAttributes?: any;
    setNodeRef?: (node: HTMLElement | null) => void;
    style?: React.CSSProperties;
    onClick?: () => void;
    onPriorityChange?: (taskId: any, newPriority: string) => void;
    onStatusChange?: (taskId: any, newStatus: string) => void;
    onDelete?: (taskId: any) => void;
    onSubtaskToggle?: (subtaskId: any, newStatus: string) => void;
    onSubtaskUpdate?: (subtaskId: any, updates: { title?: string }) => void;
    onSubtaskDelete?: (subtaskId: any) => void;
    onSubtaskAdd?: (parentTaskId: any, title: string) => void;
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
    in_progress: { icon: Circle, color: 'text-blue-400' },
    review: { icon: Circle, color: 'text-purple-400' },
    done: { icon: CheckCircle2, color: 'text-green-400' },
};

// Subtask item component with 2-click delete
interface SubtaskItemProps {
    subtask: any;
    onToggle?: (subtaskId: any, newStatus: string) => void;
    onUpdate?: (subtaskId: any, updates: { title?: string }) => void;
    onDelete?: (subtaskId: any) => void;
}

function SubtaskItem({ subtask, onToggle, onUpdate, onDelete }: SubtaskItemProps) {
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

    return (
        <div
            className="flex items-center gap-2 group/subtask py-1.5 px-3 rounded-md hover:bg-surface-hover/50 transition-colors"
            onClick={(e) => e.stopPropagation()}
        >
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onToggle?.(subtask._id, subtask.status === 'done' ? 'todo' : 'done');
                }}
                className="hover:scale-110 transition-transform flex-shrink-0"
            >
                {subtask.status === 'done' ? (
                    <CheckCircle2 className="w-4 h-4 text-green-400" />
                ) : (
                    <Circle className="w-4 h-4 text-muted/60" />
                )}
            </button>

            <input
                type="text"
                value={subtask.title}
                onChange={(e) => onUpdate?.(subtask._id, { title: e.target.value })}
                onBlur={() => onUpdate?.(subtask._id, { title: subtask.title })}
                className={`
                    flex-1 bg-transparent text-sm min-w-0
                    ${subtask.status === 'done' ? 'line-through text-muted' : 'text-muted/90'}
                    focus:text-foreground focus:outline-none focus:ring-1 focus:ring-primary/30 rounded px-1 -ml-1
                `}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
            />

            <button
                onClick={(e) => {
                    e.stopPropagation();
                    if (isConfirmingDelete) {
                        onDelete?.(subtask._id);
                        setIsConfirmingDelete(false);
                    } else {
                        setIsConfirmingDelete(true);
                        setTimeout(() => setIsConfirmingDelete(false), 3000);
                    }
                }}
                className={`opacity-0 group-hover/subtask:opacity-100 transition-all p-1 rounded flex-shrink-0 ${
                    isConfirmingDelete
                        ? 'text-red-500 bg-red-500/20 opacity-100'
                        : 'text-muted hover:text-red-400 hover:bg-red-400/10'
                }`}
            >
                {isConfirmingDelete ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                )}
            </button>
        </div>
    );
}

export function TaskCard({
    task,
    isDragging,
    isOverlay,
    isOver,
    onClick,
    onPriorityChange,
    onStatusChange,
    onDelete,
    onSubtaskToggle,
    onSubtaskUpdate,
    onSubtaskDelete,
    onSubtaskAdd,
    dragListeners,
    dragAttributes,
    setNodeRef,
    style
}: TaskCardProps) {
    const [expanded, setExpanded] = useState(true);
    const [isCompleting, setIsCompleting] = useState(false);
    const [isAddingSubtask, setIsAddingSubtask] = useState(false);
    const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

    // Fetch subtasks separately since they're not included in the kanban query
    const { subtasks, add: addSubtask } = useSubtasks(task._id);

    const priority = priorityConfig[task.priority || 'medium'];
    const status = statusConfig[task.status];
    const completedSubtasks = subtasks?.filter((s: any) => s.status === 'done').length || 0;
    const totalSubtasks = subtasks?.length || 0;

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
        <motion.div
            layout={!isDragging}
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
            ref={setNodeRef}
            style={style}
            className={`
                relative p-3 md:p-4 rounded-lg
                ${isOverlay
                    ? 'bg-surface/60 backdrop-blur-md shadow-2xl ring-2 ring-blue-500/50 z-50 scale-105 rotate-2 cursor-grabbing'
                    : (isDragging ? 'opacity-0' : 'bg-surface/60 backdrop-blur-md border border-border hover:border-foreground/10 cursor-pointer hover:scale-[1.02]')}
                transition-[box-shadow,background-color,border-color] duration-200 group
            `}
            onClick={onClick}
        >
            {/* Drag Handle */}
            <div
                {...dragListeners}
                {...dragAttributes}
                className="absolute left-1 top-1/2 -translate-y-1/2 opacity-0 md:opacity-0 group-hover:opacity-100 cursor-grab active:cursor-grabbing p-1 outline-none"
            >
                <GripVertical className="w-4 h-4 text-muted" />
            </div>

            <div className="pl-4">
                {/* Header */}
                <div className="flex items-start justify-between gap-2 mt-1 transition-[padding] duration-200 group-hover:pr-8">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                if (onStatusChange) {
                                    if (task.status !== 'done') {
                                        setExpanded(false); // Collapse subtasks if open
                                        setIsCompleting(true);
                                        // Wait for animation to finish before updating state
                                        setTimeout(() => {
                                            onStatusChange(task._id, 'done');
                                        }, 600);
                                    } else {
                                        onStatusChange(task._id, 'todo');
                                    }
                                }
                            }}
                            className="hover:opacity-80 transition-opacity p-1 -ml-1"
                            disabled={isCompleting}
                        >
                            {task.status === 'done' ? (
                                <CheckCircle2 className={`w-5 h-5 ${status.color}`} />
                            ) : isCompleting ? (
                                <div className="relative w-5 h-5 flex items-center justify-center">
                                    <motion.svg
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        className="w-5 h-5 text-green-400"
                                        initial="hidden"
                                        animate="visible"
                                    >
                                        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" className="opacity-20" />
                                        <motion.path
                                            d="M8 12L11 15L16 9"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            variants={{
                                                hidden: { pathLength: 0, opacity: 0 },
                                                visible: {
                                                    pathLength: 1,
                                                    opacity: 1,
                                                    transition: {
                                                        duration: 0.3,
                                                        ease: "easeOut"
                                                    }
                                                }
                                            }}
                                        />
                                    </motion.svg>
                                </div>
                            ) : (
                                <status.icon className={`w-5 h-5 ${status.color}`} />
                            )}
                        </button>
                        <div className="relative">
                            <h4 className={`text-sm font-medium text-foreground ${task.status === 'done' ? 'line-through text-muted' : ''} transition-colors duration-300 ${isCompleting ? 'text-muted' : ''}`}>
                                {task.title}
                            </h4>
                            {isCompleting && (
                                <motion.div
                                    initial={{ width: "0%" }}
                                    animate={{ width: "100%" }}
                                    transition={{ duration: 0.4, ease: "easeInOut" }}
                                    className="absolute top-1/2 left-0 h-[1px] bg-foreground/50 -translate-y-1/2 z-10"
                                />
                            )}
                        </div>
                    </div>
                    {task.priority && (
                        <button
                            onClick={handlePriorityClick}
                            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${priority.className} ${!isMaxPriority ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                        >
                            <priority.icon className="w-3 h-3" />
                            <span className="hidden sm:inline">{priority.label}</span>
                        </button>
                    )}
                </div>

                {/* Delete Button - 2-click confirmation */}
                {onDelete && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            if (isConfirmingDelete) {
                                onDelete(task._id);
                                setIsConfirmingDelete(false);
                            } else {
                                setIsConfirmingDelete(true);
                                // Auto-reset after 3 seconds
                                setTimeout(() => setIsConfirmingDelete(false), 3000);
                            }
                        }}
                        className={`absolute right-4 top-4 p-2 rounded-md opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-all duration-200 z-10 backdrop-blur-sm ${
                            isConfirmingDelete
                                ? 'text-red-500 bg-red-500/20 hover:bg-red-500/30'
                                : 'text-muted hover:text-red-400 hover:bg-red-400/10 bg-surface/80'
                        }`}
                    >
                        {isConfirmingDelete ? (
                            <AlertTriangle className="w-4 h-4" />
                        ) : (
                            <Trash2 className="w-4 h-4" />
                        )}
                    </button>
                )}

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

                {/* Subtasks Section */}
                {subtasks && subtasks.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-border/50">
                        {/* Collapsible Subtasks List with Animation */}
                        <motion.div
                            initial={false}
                            animate={{
                                height: expanded ? "auto" : 0,
                                opacity: expanded ? 1 : 0
                            }}
                            transition={{
                                height: { duration: 0.3, ease: "easeInOut" },
                                opacity: { duration: 0.2 }
                            }}
                            className="overflow-hidden"
                        >
                            <div className="space-y-1 pb-2">
                                {subtasks.map((subtask: any) => (
                                    <SubtaskItem
                                        key={subtask._id}
                                        subtask={subtask}
                                        onToggle={onSubtaskToggle}
                                        onUpdate={onSubtaskUpdate}
                                        onDelete={onSubtaskDelete}
                                    />
                                ))}

                                {/* Add Subtask Button */}
                                {!isAddingSubtask ? (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsAddingSubtask(true);
                                            setNewSubtaskTitle("");
                                        }}
                                        className="flex items-center gap-2 py-2 px-3 text-sm text-muted/60 hover:text-muted transition-colors w-full rounded-md hover:bg-surface-hover/50"
                                    >
                                        <Plus className="w-4 h-4" />
                                        <span>Add subtask</span>
                                    </button>
                                ) : (
                                    <div 
                                        className="flex items-center gap-2 py-2 px-3"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <Circle className="w-4 h-4 text-muted/40 flex-shrink-0" />
                                        <input
                                            autoFocus
                                            type="text"
                                            placeholder="What needs to be done?"
                                            value={newSubtaskTitle}
                                            onChange={(e) => setNewSubtaskTitle(e.target.value)}
                                            className="flex-1 bg-surface-hover/50 text-sm rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary/30 text-foreground placeholder:text-muted/40"
                                            onClick={(e) => e.stopPropagation()}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && newSubtaskTitle.trim()) {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    addSubtask({ title: newSubtaskTitle.trim() });
                                                    setNewSubtaskTitle("");
                                                }
                                                if (e.key === 'Escape') {
                                                    e.stopPropagation();
                                                    setIsAddingSubtask(false);
                                                    setNewSubtaskTitle("");
                                                }
                                            }}
                                            onBlur={(e) => {
                                                e.stopPropagation();
                                                if (newSubtaskTitle.trim()) {
                                                    addSubtask({ title: newSubtaskTitle.trim() });
                                                }
                                                setIsAddingSubtask(false);
                                                setNewSubtaskTitle("");
                                            }}
                                        />
                                    </div>
                                )}
                            </div>
                        </motion.div>

                        {/* Toggle Button at Bottom */}
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                setExpanded(!expanded);
                            }}
                            className="flex items-center justify-center gap-2 py-2 text-sm text-muted hover:text-foreground transition-colors w-full rounded-md hover:bg-surface-hover/50"
                        >
                            {expanded ? (
                                <>
                                    <ChevronUp className="w-4 h-4" />
                                    <span className="font-medium">Hide subtasks</span>
                                </>
                            ) : (
                                <>
                                    <ChevronDown className="w-4 h-4" />
                                    <span className="font-medium">
                                        {completedSubtasks}/{totalSubtasks} subtasks
                                    </span>
                                    {completedSubtasks === totalSubtasks && totalSubtasks > 0 && (
                                        <CheckCircle2 className="w-4 h-4 text-green-400" />
                                    )}
                                </>
                            )}
                        </button>
                    </div>
                )}
            </div>
        </motion.div >
    );
}
