'use client';

import { useState, useCallback, use, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, MoreHorizontal, Settings, Users, List, Calendar, Kanban } from 'lucide-react'
import { motion } from 'framer-motion';
import { DndContext, DragEndEvent, DragStartEvent, DragOverlay, useSensor, useSensors, PointerSensor, closestCenter } from '@dnd-kit/core';
import { useKanban } from '@/features/projects/hooks/useKanban';
import { KanbanColumn } from '@/features/projects/components/KanbanColumn';
import { ListColumn } from '@/features/projects/components/ListColumn';
import { TaskCard } from '@/features/projects/components/TaskCard';
import { ProjectListView } from '@/features/projects/components/ProjectListView';
import { AICommandInput } from '@/features/projects/components/AICommandInput';
import { TaskModal } from '@/features/projects/components/TaskModal';
import { QuickAddTask } from '@/features/projects/components/QuickAddTask';
import { Id } from '@/convex/_generated/dataModel';

export default function ProjectBoardPage({ params }: { params: Promise<{ projectId: string }> }) {
    // Unwrap the params Promise using React.use()
    const { projectId } = use(params);
    const router = useRouter();
    const [viewMode, setViewMode] = useState<'kanban' | 'list'>('list');
    const [selectedTask, setSelectedTask] = useState<any>(null);
    const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
    const [activeTask, setActiveTask] = useState<any>(null);

    const columns = [
        { id: 'todo', title: 'To Do', color: '#6b7280' },
        { id: 'in_progress', title: 'In Progress', color: '#3b82f6' },
        { id: 'review', title: 'Review', color: '#8b5cf6' },
        { id: 'done', title: 'Done', color: '#22c55e' },
    ];

    const {
        kanbanData,
        isLoading,
        handleDragEnd,
        moveTask,
        updateTaskStatus,
        updateTaskPriority,
        removeTask,
        toggleSubtaskStatus,
        updateSubtaskTitle,
        addSubtask,
        deleteSubtask,
    } = useKanban(projectId as Id<"projects">);

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        })
    );


    const handleDragStart = useCallback((event: DragStartEvent) => {
        const { active } = event;
        const activeId = active.id;

        // Find the task being dragged
        let task = null;
        if (kanbanData && kanbanData.columns) {
            Object.values(kanbanData.columns).forEach((tasks) => {
                const found = Array.isArray(tasks) && tasks.find((t) => t._id.toString() === activeId);
                if (found) {
                    task = found;
                }
            });
        }
        setActiveTask(task);
    }, [kanbanData]);

    const handleDragEndEvent = useCallback((event: DragEndEvent) => {
        const { active, over } = event;
        if (!over) return;

        const activeId = active.id as string;
        const overId = over.id as string;

        // Check if overId is a column ID
        const isColumn = columns.some(col => col.id === overId);

        let newStatus = '';
        let overTaskId: string | null = null;

        if (isColumn) {
            newStatus = overId;
            overTaskId = null;
        } else {
            // It's a task. Find the task to get its status.
            let foundStatus = null;
            if (kanbanData && kanbanData.columns) {
                Object.entries(kanbanData.columns).forEach(([status, tasks]) => {
                    // @ts-ignore
                    if (tasks.some(t => t._id.toString() === overId)) {
                        foundStatus = status;
                    }
                });
            }
            newStatus = foundStatus || 'todo';
            overTaskId = overId;
        }

        handleDragEnd(activeId, overTaskId, newStatus);
        setActiveTask(null);
    }, [handleDragEnd, columns, kanbanData]);

    const handleTaskClick = (task: any) => {
        setSelectedTask(task);
        setIsTaskModalOpen(true);
    };

    const handlePriorityChange = useCallback((taskId: any, newPriority: string) => {
        updateTaskPriority(taskId, newPriority as any);
    }, [updateTaskPriority]);

    const handleStatusChange = useCallback((taskId: any, newStatus: string) => {
        updateTaskStatus(taskId, newStatus as any);
    }, [updateTaskStatus]);

    const handleDeleteTask = useCallback((taskId: any) => {
        removeTask(taskId);
    }, [removeTask]);

    const handleSubtaskToggle = useCallback((subtaskId: any, newStatus: string) => {
        toggleSubtaskStatus(subtaskId, newStatus as any);
    }, [toggleSubtaskStatus]);

    const handleSubtaskUpdate = useCallback((subtaskId: any, updates: { title?: string }) => {
        if (updates.title !== undefined) {
            updateSubtaskTitle(subtaskId, updates.title);
        }
    }, [updateSubtaskTitle]);

    const handleSubtaskAdd = useCallback((parentTaskId: any, title: string) => {
        addSubtask(parentTaskId, title);
    }, [addSubtask]);

    const handleSubtaskDelete = useCallback((subtaskId: any) => {
        deleteSubtask(subtaskId);
    }, [deleteSubtask]);

    if (isLoading || !kanbanData) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="w-8 h-8 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full">
            {/* Project Header */}
            <div className="px-4 md:px-6 py-3 md:py-4 border-b border-border bg-background/50 backdrop-blur-xl">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => router.push('/projects')}
                            className="p-2 hover:bg-surface-hover rounded-lg transition-colors shrink-0"
                        >
                            <ArrowLeft className="w-5 h-5 text-muted" />
                        </button>
                        <div className="min-w-0">
                            <h1 className="text-lg md:text-xl font-bold text-foreground truncate">{kanbanData.project?.name}</h1>
                            {kanbanData.project?.description && (
                                <p className="text-xs md:text-sm text-muted truncate hidden md:block">{kanbanData.project?.description}</p>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-2 md:gap-3">
                        <button className="p-2 hover:bg-surface-hover rounded-lg transition-colors md:hidden">
                            <Users className="w-5 h-5 text-muted" />
                        </button>
                        {/* View Toggle */}
                        <div className="flex items-center gap-1 p-1 bg-surface/50 rounded-lg">
                            <button
                                onClick={() => setViewMode('list')}
                                className={`p-2 rounded-md transition-colors ${viewMode === 'list' ? 'bg-surface-hover text-foreground' : 'text-muted hover:text-foreground'
                                    }`}
                            >
                                <List className="w-4 h-4" />
                            </button>
                            <button
                                onClick={() => setViewMode('kanban')}
                                className={`p-2 rounded-md transition-colors ${viewMode === 'kanban' ? 'bg-surface-hover text-foreground' : 'text-muted hover:text-foreground'
                                    }`}
                            >
                                <Kanban className="w-4 h-4" />
                            </button>
                        </div>

                        <button className="p-2 hover:bg-surface-hover rounded-lg transition-colors hidden md:flex">
                            <Users className="w-5 h-5 text-muted" />
                        </button>

                    </div>
                </div>
            </div>

            {/* Main Content Area */}
            <div className="flex-1 overflow-hidden min-h-0 relative flex flex-col">
                {/* Kanban Board */}
                {viewMode === 'kanban' && (
                    <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEndEvent}
                    >
                        <div className="flex-1 overflow-x-auto overflow-y-hidden p-6 h-full">
                            <div className="flex gap-4 h-full min-w-max">
                                {columns.map((column) => (
                                    <KanbanColumn
                                        key={column.id}
                                        id={column.id}
                                        projectId={projectId as Id<"projects">}
                                        title={column.title}
                                        color={column.color}
                                        tasks={kanbanData.columns[column.id as keyof typeof kanbanData.columns] || []}
                                        onTaskClick={handleTaskClick}
                                        onPriorityChange={handlePriorityChange}
                                        onSubtaskToggle={handleSubtaskToggle}
                                        onSubtaskUpdate={handleSubtaskUpdate}
                                        onSubtaskDelete={handleSubtaskDelete}
                                        onSubtaskAdd={handleSubtaskAdd}
                                    />
                                ))}
                            </div>
                        </div>
                        <DragOverlay>
                            {activeTask ? (
                                <div className="rotate-[2deg] cursor-grabbing w-[300px]">
                                    <TaskCard
                                        task={activeTask}
                                        isDragging
                                    />
                                </div>
                            ) : null}
                        </DragOverlay>
                    </DndContext>
                )}

                {/* List View */}
                {viewMode === 'list' && (
                    <ProjectListView
                        projectId={projectId}
                        columns={columns}
                        tasks={kanbanData.columns}
                        onTaskClick={handleTaskClick}
                        onDragEnd={(active, over, status, newIndex) => handleDragEnd(active, over, status, newIndex)}
                        onPriorityChange={handlePriorityChange}
                        onStatusChange={handleStatusChange}
                        onDelete={handleDeleteTask}
                        onSubtaskToggle={handleSubtaskToggle}
                        onSubtaskUpdate={handleSubtaskUpdate}
                        onSubtaskAdd={handleSubtaskAdd}
                        onSubtaskDelete={handleSubtaskDelete}
                    />
                )}
            </div>

            {/* AI Command Input */}
            <div className="px-6 py-4 border-t border-border bg-background/50 backdrop-blur-xl">
                <AICommandInput
                    projectId={projectId}
                    onTaskGenerated={() => {
                        // Kanban data will auto-refresh
                    }}
                />
            </div>

            {/* Task Modal */}
            {isTaskModalOpen && selectedTask && (
                <TaskModal
                    task={selectedTask}
                    isOpen={isTaskModalOpen}
                    onClose={() => {
                        setIsTaskModalOpen(false);
                        setSelectedTask(null);
                    }}
                />
            )}
        </div>
    );
}
