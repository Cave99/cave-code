'use client';

import { useState } from 'react';
import { X, Clock, Flag, Tag, Link2, Trash2, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { format } from 'date-fns';
import { useTask, useSubtasks } from '@/features/projects/hooks/useTasks';
import { Id } from '@/convex/_generated/dataModel';

interface TaskModalProps {
    task: any;
    isOpen: boolean;
    onClose: () => void;
    onUpdate?: (updatedTask: any) => void;
}

const priorityOptions = [
    { value: 'low', label: 'Low', color: 'text-green-400' },
    { value: 'medium', label: 'Medium', color: 'text-yellow-400' },
    { value: 'high', label: 'High', color: 'text-orange-400' },
    { value: 'urgent', label: 'Urgent', color: 'text-red-400' },
];

const statusOptions = [
    { value: 'todo', label: 'To Do', color: 'text-muted' },
    { value: 'in_progress', label: 'In Progress', color: 'text-blue-400' },
    { value: 'review', label: 'Review', color: 'text-purple-400' },
    { value: 'done', label: 'Done', color: 'text-green-400' },
];

export function TaskModal({ task: initialTask, isOpen, onClose, onUpdate }: TaskModalProps) {
    const { task, update, remove, addTag, removeTag } = useTask(initialTask?._id as Id<"tasks">);
    const { subtasks, add: addSubtask } = useSubtasks(initialTask?._id as Id<"tasks">);

    const [isEditing, setIsEditing] = useState(false);
    const [editTitle, setEditTitle] = useState(initialTask?.title || '');
    const [editDescription, setEditDescription] = useState(initialTask?.description || '');
    const [newSubtask, setNewSubtask] = useState('');

    const currentTask = task || initialTask;

    if (!isOpen || !currentTask) return null;

    const handleSave = async () => {
        await update({
            title: editTitle,
            description: editDescription,
        });
        setIsEditing(false);
    };

    const handleAddSubtask = async () => {
        if (!newSubtask.trim()) return;
        await addSubtask({ title: newSubtask });
        setNewSubtask('');
    };

    const handleStatusChange = async (status: string) => {
        await update({ status: status as any });
    };

    const handlePriorityChange = async (priority: string) => {
        await update({ priority: priority as any });
    };

    const completedSubtasks = (subtasks || []).filter((s: typeof subtasks[0]) => s.status === 'done').length || 0;
    const totalSubtasks = subtasks?.length || 0;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                onClick={onClose}
            >
                <motion.div
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    className="bg-surface/95 backdrop-blur-xl border border-border rounded-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="flex items-start justify-between p-6 border-b border-border">
                        <div className="flex-1 pr-4">
                            {isEditing ? (
                                <input
                                    type="text"
                                    value={editTitle}
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    className="w-full bg-transparent text-xl font-semibold text-foreground focus:outline-none"
                                    autoFocus
                                />
                            ) : (
                                <h2 className="text-xl font-semibold text-foreground">{currentTask.title}</h2>
                            )}

                            <div className="flex items-center gap-3 mt-2 text-xs text-muted">
                                <span className="px-2 py-0.5 rounded-full bg-surface-hover">
                                    {currentTask.status?.replace('_', ' ')}
                                </span>
                                {currentTask.priority && (
                                    <span>{currentTask.priority} priority</span>
                                )}
                                {currentTask.dueDate && (
                                    <span className="flex items-center gap-1">
                                        <Clock className="w-3 h-3" />
                                        Due {format(currentTask.dueDate, 'MMM d, yyyy')}
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            {isEditing ? (
                                <>
                                    <button
                                        onClick={() => setIsEditing(false)}
                                        className="px-3 py-1.5 text-xs text-muted hover:text-foreground transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={handleSave}
                                        className="px-3 py-1.5 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-500 transition-colors"
                                    >
                                        Save
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button
                                        onClick={() => {
                                            setEditTitle(currentTask.title);
                                            setEditDescription(currentTask.description || '');
                                            setIsEditing(true);
                                        }}
                                        className="px-3 py-1.5 text-xs text-muted hover:text-foreground transition-colors"
                                    >
                                        Edit
                                    </button>
                                    <button
                                        onClick={() => {
                                            remove();
                                            onClose();
                                        }}
                                        className="p-2 text-muted hover:text-red-400 transition-colors"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </>
                            )}
                            <button
                                onClick={onClose}
                                className="p-2 hover:bg-surface-hover rounded-lg transition-colors"
                            >
                                <X className="w-5 h-5 text-muted" />
                            </button>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="p-6 overflow-y-auto max-h-[50vh]">
                        {/* Description */}
                        <div className="mb-6">
                            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Description</h3>
                            {isEditing ? (
                                <textarea
                                    value={editDescription}
                                    onChange={(e) => setEditDescription(e.target.value)}
                                    className="w-full bg-surface/50 border border-border rounded-lg p-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                    rows={4}
                                    placeholder="Add a description..."
                                />
                            ) : (
                                <p className="text-sm text-foreground/80">
                                    {currentTask.description || 'No description'}
                                </p>
                            )}
                        </div>

                        {/* Subtasks */}
                        {totalSubtasks > 0 && (
                            <div className="mb-6">
                                <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                                    Subtasks ({completedSubtasks}/{totalSubtasks})
                                </h3>
                                <div className="space-y-2">
                                    {subtasks?.map((subtask: any) => (
                                        <div key={subtask._id} className="flex items-center gap-2 p-2 bg-surface/50 rounded-lg">
                                            <CheckCircle2 className={`w-4 h-4 ${subtask.status === 'done' ? 'text-green-400' : 'text-muted'}`} />
                                            <span className={`text-sm ${subtask.status === 'done' ? 'line-through text-muted' : 'text-foreground'}`}>
                                                {subtask.title}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Add subtask */}
                        <div className="mb-6">
                            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Add Subtask</h3>
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={newSubtask}
                                    onChange={(e) => setNewSubtask(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleAddSubtask()}
                                    placeholder="Enter subtask..."
                                    className="flex-1 bg-surface/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                />
                                <button
                                    onClick={handleAddSubtask}
                                    className="px-3 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-500 transition-colors"
                                >
                                    Add
                                </button>
                            </div>
                        </div>

                        {/* Properties */}
                        <div className="grid grid-cols-2 gap-4">
                            {/* Status */}
                            <div>
                                <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Status</h3>
                                <div className="flex flex-wrap gap-2">
                                    {statusOptions.map((option) => (
                                        <button
                                            key={option.value}
                                            onClick={() => handleStatusChange(option.value)}
                                            className={`px-2 py-1 text-xs rounded-lg transition-colors ${
                                                currentTask.status === option.value
                                                    ? `${option.color} bg-surface-hover`
                                                    : 'text-muted hover:text-foreground hover:bg-surface-hover'
                                            }`}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Priority */}
                            <div>
                                <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Priority</h3>
                                <div className="flex flex-wrap gap-2">
                                    {priorityOptions.map((option) => (
                                        <button
                                            key={option.value}
                                            onClick={() => handlePriorityChange(option.value)}
                                            className={`px-2 py-1 text-xs rounded-lg transition-colors ${
                                                currentTask.priority === option.value
                                                    ? `${option.color} bg-surface-hover`
                                                    : 'text-muted hover:text-foreground hover:bg-surface-hover'
                                            }`}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
}
