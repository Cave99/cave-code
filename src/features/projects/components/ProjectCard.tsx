'use client';

import { Folder, MoreHorizontal, Calendar, CheckCircle2 } from 'lucide-react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { format } from 'date-fns';

interface ProjectCardProps {
    project: {
        _id: any;
        name: string;
        description?: string;
        color?: string;
        status: string;
        createdAt: number;
    };
    taskCount?: {
        todo: number;
        in_progress: number;
        done: number;
    };
}

const statusColors: Record<string, string> = {
    active: 'bg-green-500/10 text-green-400 border-green-500/20',
    completed: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    on_hold: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20',
    archived: 'bg-gray-500/10 text-gray-400 border-gray-500/20',
};

export function ProjectCard({ project, taskCount }: ProjectCardProps) {
    const progress = taskCount
        ? Math.round((taskCount.done / (taskCount.todo + taskCount.in_progress + taskCount.done)) * 100)
        : 0;

    return (
        <Link href={`/projects/${project._id}`}>
            <motion.div
                whileHover={{ y: -2 }}
                className="group relative p-4 bg-surface/40 backdrop-blur-xl border border-border rounded-xl hover:border-foreground/10 transition-all cursor-pointer"
            >
                {/* Color Bar */}
                <div
                    className="absolute left-0 top-4 bottom-4 w-1 rounded-r-full"
                    style={{ backgroundColor: project.color || '#3b82f6' }}
                />

                <div className="pl-3">
                    <div className="flex items-start justify-between mb-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <Folder className="w-4 h-4 shrink-0" style={{ color: project.color || '#64748b' }} />
                            <h3 className="font-medium text-foreground group-hover:text-blue-400 transition-colors truncate">
                                {project.name}
                            </h3>
                        </div>
                        <button
                            onClick={(e) => e.preventDefault()}
                            className="opacity-100 md:opacity-0 p-2 -mr-2 -mt-2 hover:bg-surface-hover rounded-lg transition-all shrink-0"
                        >
                            <MoreHorizontal className="w-4 h-4 text-muted" />
                        </button>
                    </div>

                    {project.description && (
                        <p className="text-xs text-muted line-clamp-2 mb-3">
                            {project.description}
                        </p>
                    )}

                    <div className="flex items-center gap-3 mb-3">
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border ${statusColors[project.status] || statusColors.active}`}>
                            {project.status}
                        </span>
                        <span className="text-[10px] text-muted">
                            {format(project.createdAt, 'MMM d, yyyy')}
                        </span>
                    </div>

                    {/* Progress Bar */}
                    {taskCount && (
                        <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-muted">
                                <span>Progress</span>
                                <span>{progress}%</span>
                            </div>
                            <div className="h-1 bg-surface-hover rounded-full overflow-hidden">
                                <motion.div
                                    initial={{ width: 0 }}
                                    animate={{ width: `${progress}%` }}
                                    className="h-full rounded-full"
                                    style={{ backgroundColor: project.color || '#3b82f6' }}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </motion.div>
        </Link>
    );
}
